<?php
// FILE: api/kasir.php

function ensure_kasir_schema(PDO $pdo): void {
    static $checked = false;
    if ($checked) {
        return;
    }
    $checked = true;

    $pdo->exec("
        ALTER TABLE order_items
        MODIFY status ENUM('queued', 'preparing', 'ready', 'served', 'cancelled') NOT NULL DEFAULT 'queued'
    ");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS voids (
          id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          order_id INT UNSIGNED NOT NULL,
          order_item_id INT UNSIGNED DEFAULT NULL,
          order_code VARCHAR(24) NOT NULL,
          item_name VARCHAR(120) NOT NULL,
          qty SMALLINT UNSIGNED NOT NULL DEFAULT 1,
          void_amount INT UNSIGNED NOT NULL DEFAULT 0,
          reason VARCHAR(255) NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_voids_order (order_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
}

function handle_kasir_orders(array $in): void {
    $pdo = db();
    ensure_kasir_schema($pdo);

    $stmt = $pdo->prepare("
        SELECT *
        FROM orders
        WHERE payment_status = 'unpaid'
          AND status NOT IN ('completed', 'cancelled')
        ORDER BY created_at ASC, id ASC
    ");
    $stmt->execute();
    $orders = $stmt->fetchAll();

    if (!empty($orders)) {
        $ids = array_map(fn($r) => (int)$r['id'], $orders);
        $ph = implode(',', array_fill(0, count($ids), '?'));

        $stmtItems = $pdo->prepare("
            SELECT *
            FROM order_items
            WHERE order_id IN ($ph)
            ORDER BY id ASC
        ");
        $stmtItems->execute($ids);
        $allItems = $stmtItems->fetchAll();

        $byOrder = [];
        foreach ($allItems as $it) {
            $byOrder[(int)$it['order_id']][] = $it;
        }

        foreach ($orders as &$ord) {
            $ord['items'] = $byOrder[(int)$ord['id']] ?? [];
        }
        unset($ord);
    }

    $nowStr = $pdo->query('SELECT NOW()')->fetchColumn();

    out(true, 'Daftar pesanan kasir dimuat', [
        'server_time' => $nowStr,
        'orders' => $orders,
    ]);
}

function validate_kasir_voucher(PDO $pdo, string $code, int $subtotal): array {
    $code = strtoupper(trim($code));
    if ($code === '') {
        return ['ok' => true, 'discount' => 0, 'voucher' => null];
    }

    $stmt = $pdo->prepare('SELECT * FROM vouchers WHERE code = ? AND is_active = 1 LIMIT 1 FOR UPDATE');
    $stmt->execute([$code]);
    $v = $stmt->fetch();

    if (!$v) {
        return ['ok' => false, 'msg' => 'Kode voucher tidak ditemukan atau nonaktif.'];
    }
    if ((int)$v['used_count'] >= (int)$v['quota']) {
        return ['ok' => false, 'msg' => 'Kuota voucher sudah habis.'];
    }
    if (isset($v['expires_at']) && $v['expires_at'] !== null && strtotime($v['expires_at']) < time()) {
        return ['ok' => false, 'msg' => 'Voucher sudah kedaluwarsa.'];
    }
    if ($subtotal < (int)$v['min_spend']) {
        return [
            'ok' => false,
            'msg' => 'Minimal belanja Rp ' . number_format((int)$v['min_spend'], 0, ',', '.') . ' untuk voucher ini.',
        ];
    }

    $discount = $v['type'] === 'percent'
        ? (int)round($subtotal * ((int)$v['value'] / 100))
        : (int)$v['value'];
    if ($discount > $subtotal) {
        $discount = $subtotal;
    }

    return ['ok' => true, 'discount' => $discount, 'voucher' => $v];
}

function handle_kasir_pay(array $in): void {
    $orderId = (int)($in['order_id'] ?? 0);
    $method = strtolower(trim((string)($in['payment_method'] ?? 'cash')));
    $cashReceived = max(0, (int)($in['cash_received'] ?? 0));
    $voucherCode = strtoupper(trim((string)($in['voucher_code'] ?? '')));

    if ($orderId <= 0 || !in_array($method, ['cash', 'qris', 'debit'], true)) {
        out(false, 'Data pembayaran tidak valid.');
    }

    $pdo = db();
    ensure_kasir_schema($pdo);

    try {
        $pdo->beginTransaction();

        $stmtOrd = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1 FOR UPDATE');
        $stmtOrd->execute([$orderId]);
        $order = $stmtOrd->fetch();

        if (!$order) {
            $pdo->rollBack();
            out(false, 'Pesanan tidak ditemukan.');
        }
        if ($order['payment_status'] === 'paid' || $order['status'] === 'completed') {
            $pdo->rollBack();
            out(false, 'Pesanan ini sudah lunas sebelumnya (pembayaran ganda ditolak).');
        }
        if ($order['status'] === 'cancelled') {
            $pdo->rollBack();
            out(false, 'Pesanan yang sudah dibatalkan tidak dapat dibayar.');
        }

        $stmtItems = $pdo->prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
        $stmtItems->execute([$orderId]);
        $items = $stmtItems->fetchAll();

        $subtotal = 0;
        $activeCount = 0;
        foreach ($items as $it) {
            if ($it['status'] !== 'cancelled') {
                $subtotal += (int)$it['subtotal'];
                $activeCount++;
            }
        }

        if ($activeCount === 0) {
            $pdo->rollBack();
            out(false, 'Tidak ada item aktif pada pesanan ini.');
        }

        $discount = 0;
        $finalVoucherCode = null;
        $existingVoucher = strtoupper(trim((string)($order['voucher_code'] ?? '')));

        if ($voucherCode !== '') {
            if ($voucherCode === $existingVoucher) {
                $stmtV = $pdo->prepare('SELECT * FROM vouchers WHERE code = ? LIMIT 1');
                $stmtV->execute([$voucherCode]);
                $vRow = $stmtV->fetch();
                if ($vRow && $subtotal >= (int)$vRow['min_spend']) {
                    $discount = $vRow['type'] === 'percent'
                        ? (int)round($subtotal * ((int)$vRow['value'] / 100))
                        : (int)$vRow['value'];
                    if ($discount > $subtotal) {
                        $discount = $subtotal;
                    }
                    $finalVoucherCode = $voucherCode;
                }
            } else {
                $vRes = validate_kasir_voucher($pdo, $voucherCode, $subtotal);
                if (!$vRes['ok']) {
                    $pdo->rollBack();
                    out(false, $vRes['msg']);
                }
                $discount = $vRes['discount'];
                $finalVoucherCode = $voucherCode;

                $updV = $pdo->prepare('UPDATE vouchers SET used_count = used_count + 1 WHERE id = ?');
                $updV->execute([(int)$vRes['voucher']['id']]);
            }
        }

        $total = max(0, $subtotal - $discount);

        if ($method === 'cash') {
            if ($cashReceived < $total) {
                $pdo->rollBack();
                out(false, 'Uang tunai diterima kurang dari total tagihan.');
            }
            $changeAmount = $cashReceived - $total;
        } else {
            $cashReceived = $total;
            $changeAmount = 0;
        }

        $updOrd = $pdo->prepare("
            UPDATE orders
            SET subtotal = ?, discount = ?, total = ?, voucher_code = ?,
                payment_method = ?, payment_status = 'paid', status = 'completed'
            WHERE id = ?
        ");
        $updOrd->execute([
            $subtotal,
            $discount,
            $total,
            $finalVoucherCode,
            $method,
            $orderId,
        ]);

        $pdo->commit();

        $order['subtotal'] = $subtotal;
        $order['discount'] = $discount;
        $order['total'] = $total;
        $order['voucher_code'] = $finalVoucherCode;
        $order['payment_method'] = $method;
        $order['payment_status'] = 'paid';
        $order['status'] = 'completed';

        out(true, 'Pembayaran berhasil dicatat.', [
            'order' => $order,
            'items' => $items,
            'cash_received' => $cashReceived,
            'change_amount' => $changeAmount,
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        out(false, 'Gagal memproses pembayaran: ' . $e->getMessage(), null, 500);
    }
}

function handle_kasir_cancel(array $in): void {
    $mode = trim((string)($in['mode'] ?? 'item'));
    $orderId = (int)($in['order_id'] ?? 0);
    $itemId = (int)($in['item_id'] ?? 0);
    $reason = mb_substr(trim((string)($in['reason'] ?? '')), 0, 250);

    if ($orderId <= 0 || !in_array($mode, ['item', 'order'], true)) {
        out(false, 'Parameter void tidak valid.');
    }
    if ($reason === '') {
        out(false, 'Alasan pembatalan wajib diisi.');
    }

    $pdo = db();
    ensure_kasir_schema($pdo);

    try {
        $pdo->beginTransaction();

        $stmtOrd = $pdo->prepare('SELECT * FROM orders WHERE id = ? LIMIT 1 FOR UPDATE');
        $stmtOrd->execute([$orderId]);
        $order = $stmtOrd->fetch();

        if (!$order) {
            $pdo->rollBack();
            out(false, 'Pesanan tidak ditemukan.');
        }
        if ($order['payment_status'] === 'paid') {
            $pdo->rollBack();
            out(false, 'Pesanan yang sudah lunas tidak dapat di-void.');
        }

        $stmtVoid = $pdo->prepare('
            INSERT INTO voids (order_id, order_item_id, order_code, item_name, qty, void_amount, reason)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        ');
        $stmtCancelItem = $pdo->prepare("UPDATE order_items SET status = 'cancelled' WHERE id = ?");
        $stmtRestoreStock = $pdo->prepare('UPDATE menus SET stock = stock + ? WHERE id = ?');

        if ($mode === 'order') {
            $stmtItems = $pdo->prepare("SELECT * FROM order_items WHERE order_id = ? AND status <> 'cancelled' FOR UPDATE");
            $stmtItems->execute([$orderId]);
            $activeItems = $stmtItems->fetchAll();

            foreach ($activeItems as $it) {
                $stmtCancelItem->execute([(int)$it['id']]);
                $stmtRestoreStock->execute([(int)$it['qty'], (int)$it['menu_id']]);
                $stmtVoid->execute([
                    $orderId,
                    (int)$it['id'],
                    $order['code'],
                    $it['menu_name'],
                    (int)$it['qty'],
                    (int)$it['subtotal'],
                    $reason,
                ]);
            }

            $updOrd = $pdo->prepare("UPDATE orders SET subtotal = 0, discount = 0, total = 0, status = 'cancelled' WHERE id = ?");
            $updOrd->execute([$orderId]);

            $pdo->commit();
            out(true, 'Seluruh pesanan berhasil di-void dan stok dikembalikan.');
            return;
        }

        $stmtIt = $pdo->prepare('SELECT * FROM order_items WHERE id = ? AND order_id = ? LIMIT 1 FOR UPDATE');
        $stmtIt->execute([$itemId, $orderId]);
        $item = $stmtIt->fetch();

        if (!$item || $item['status'] === 'cancelled') {
            $pdo->rollBack();
            out(false, 'Item tidak ditemukan atau sudah dibatalkan.');
        }

        $stmtCancelItem->execute([$itemId]);
        $stmtRestoreStock->execute([(int)$item['qty'], (int)$item['menu_id']]);
        $stmtVoid->execute([
            $orderId,
            $itemId,
            $order['code'],
            $item['menu_name'],
            (int)$item['qty'],
            (int)$item['subtotal'],
            $reason,
        ]);

        $stmtRem = $pdo->prepare("SELECT * FROM order_items WHERE order_id = ? AND status <> 'cancelled'");
        $stmtRem->execute([$orderId]);
        $remItems = $stmtRem->fetchAll();

        if (count($remItems) === 0) {
            $updOrd = $pdo->prepare("UPDATE orders SET subtotal = 0, discount = 0, total = 0, status = 'cancelled' WHERE id = ?");
            $updOrd->execute([$orderId]);
        } else {
            $newSubtotal = 0;
            $allReady = true;
            foreach ($remItems as $r) {
                $newSubtotal += (int)$r['subtotal'];
                if (!in_array($r['status'], ['ready', 'served'], true)) {
                    $allReady = false;
                }
            }

            $newDiscount = 0;
            $vCode = strtoupper(trim((string)($order['voucher_code'] ?? '')));
            if ($vCode !== '') {
                $stmtV = $pdo->prepare('SELECT * FROM vouchers WHERE code = ? LIMIT 1');
                $stmtV->execute([$vCode]);
                $vRow = $stmtV->fetch();
                if ($vRow && $newSubtotal >= (int)$vRow['min_spend']) {
                    $newDiscount = $vRow['type'] === 'percent'
                        ? (int)round($newSubtotal * ((int)$vRow['value'] / 100))
                        : (int)$vRow['value'];
                    if ($newDiscount > $newSubtotal) {
                        $newDiscount = $newSubtotal;
                    }
                } else {
                    $vCode = null;
                }
            } else {
                $vCode = null;
            }

            $newTotal = max(0, $newSubtotal - $newDiscount);
            $newStatus = $allReady ? 'ready' : $order['status'];

            $updOrd = $pdo->prepare('UPDATE orders SET subtotal = ?, discount = ?, total = ?, voucher_code = ?, status = ? WHERE id = ?');
            $updOrd->execute([$newSubtotal, $newDiscount, $newTotal, $vCode, $newStatus, $orderId]);
        }

        $pdo->commit();
        out(true, 'Item berhasil di-void, stok dikembalikan & total dihitung ulang.');
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        out(false, 'Gagal memproses void: ' . $e->getMessage(), null, 500);
    }
}