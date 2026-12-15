<?php
// FILE: api/kds.php

function handle_kds_list(array $in): void {
    $div = strtolower(trim((string)($in['div'] ?? 'bar')));
    if ($div !== 'bar' && $div !== 'dapur') {
        $div = 'bar';
    }

    $pdo = db();

    // Ambil order aktif (bukan completed/cancelled) yang memiliki minimal 1 item non-batal pada divisi ini
    $sqlOrders = "
        SELECT DISTINCT o.id, o.code, o.table_no, o.order_type, o.customer_name, o.status, o.created_at
        FROM orders o
        INNER JOIN order_items oi ON oi.order_id = o.id
        WHERE o.status NOT IN ('completed', 'cancelled')
          AND oi.division = ?
          AND oi.status <> 'cancelled'
        ORDER BY o.created_at ASC, o.id ASC
    ";
    $stmtOrders = $pdo->prepare($sqlOrders);
    $stmtOrders->execute([$div]);
    $orders = $stmtOrders->fetchAll();

    $tickets = [];
    if (!empty($orders)) {
        $orderIds = array_map(fn($r) => (int)$r['id'], $orders);
        $placeholders = implode(',', array_fill(0, count($orderIds), '?'));

        // Ambil semua item non-batal dari order-order tersebut untuk hitung progres divisi ini & divisi lain
        $stmtItems = $pdo->prepare("
            SELECT id, order_id, menu_id, menu_name, division, qty, options_json, note, status
            FROM order_items
            WHERE order_id IN ($placeholders)
              AND status <> 'cancelled'
            ORDER BY id ASC
        ");
        $stmtItems->execute($orderIds);
        $allItems = $stmtItems->fetchAll();

        $itemsByOrder = [];
        foreach ($allItems as $it) {
            $itemsByOrder[(int)$it['order_id']][] = $it;
        }

        $otherDiv = $div === 'bar' ? 'dapur' : 'bar';
        $otherLabel = $otherDiv === 'bar' ? 'Bar' : 'Dapur';

        foreach ($orders as $ord) {
            $oid = (int)$ord['id'];
            $ordItems = $itemsByOrder[$oid] ?? [];

            $divItems = [];
            $otherTotal = 0;
            $otherReady = 0;

            // Cek apakah order sudah ada item yang diproses/siap untuk menandai item antrean baru sebagai TAMBAHAN
            $hasProgressedItem = false;
            $minItemId = null;
            foreach ($ordItems as $it) {
                $iid = (int)$it['id'];
                if ($minItemId === null || $iid < $minItemId) {
                    $minItemId = $iid;
                }
                if (in_array($it['status'], ['preparing', 'ready', 'served'], true)) {
                    $hasProgressedItem = true;
                }
            }

            foreach ($ordItems as $it) {
                if ($it['division'] === $div) {
                    $isAddon = ($it['status'] === 'queued' && $hasProgressedItem && (int)$it['id'] > $minItemId)
                        || (isset($it['note']) && stripos((string)$it['note'], '[TAMBAHAN]') !== false);

                    $it['is_addon'] = $isAddon;
                    $divItems[] = $it;
                } elseif ($it['division'] === $otherDiv) {
                    $otherTotal++;
                    if ($it['status'] === 'ready' || $it['status'] === 'served') {
                        $otherReady++;
                    }
                }
            }

            // Hanya tampilkan tiket jika masih ada item divisi ini yang belum siap, atau seluruh order belum selesai
            if (!empty($divItems)) {
                $tickets[] = [
                    'order_id' => $oid,
                    'code' => $ord['code'],
                    'table_no' => (int)$ord['table_no'],
                    'order_type' => $ord['order_type'],
                    'customer_name' => $ord['customer_name'],
                    'status' => $ord['status'],
                    'created_at' => $ord['created_at'],
                    'items' => $divItems,
                    'other_division' => $otherTotal > 0 ? [
                        'division' => $otherDiv,
                        'label' => $otherLabel,
                        'ready' => $otherReady,
                        'total' => $otherTotal,
                    ] : null,
                ];
            }
        }
    }

    // Daftar menu milik divisi ini untuk fitur "Tandai Habis"
    $stmtMenus = $pdo->prepare('SELECT id, name, stock, is_active FROM menus WHERE division = ? AND is_active = 1 ORDER BY name ASC');
    $stmtMenus->execute([$div]);
    $menus = $stmtMenus->fetchAll();

    $nowStr = $pdo->query('SELECT NOW()')->fetchColumn();

    out(true, 'Data KDS dimuat', [
        'division' => $div,
        'server_time' => $nowStr,
        'tickets' => $tickets,
        'menus' => $menus,
    ]);
}

function sync_order_overall_status(PDO $pdo, int $orderId): void {
    $stmt = $pdo->prepare("
        SELECT
            COUNT(*) AS total_active,
            SUM(CASE WHEN status IN ('ready', 'served') THEN 1 ELSE 0 END) AS total_ready,
            SUM(CASE WHEN status = 'preparing' THEN 1 ELSE 0 END) AS total_prep
        FROM order_items
        WHERE order_id = ? AND status <> 'cancelled'
    ");
    $stmt->execute([$orderId]);
    $row = $stmt->fetch();

    $totalActive = (int)($row['total_active'] ?? 0);
    $totalReady = (int)($row['total_ready'] ?? 0);
    $totalPrep = (int)($row['total_prep'] ?? 0);

    if ($totalActive === 0) {
        return;
    }

    if ($totalReady === $totalActive) {
        // Semua item non-batal pada order sudah siap
        $upd = $pdo->prepare("UPDATE orders SET status = 'ready' WHERE id = ? AND status NOT IN ('completed', 'cancelled')");
        $upd->execute([$orderId]);
    } elseif ($totalPrep > 0 || $totalReady > 0) {
        $upd = $pdo->prepare("UPDATE orders SET status = 'processing' WHERE id = ? AND status NOT IN ('completed', 'cancelled')");
        $upd->execute([$orderId]);
    }
}

function handle_item_update(array $in): void {
    $itemId = (int)($in['item_id'] ?? 0);
    $status = trim((string)($in['status'] ?? ''));

    if ($itemId <= 0 || !in_array($status, ['queued', 'preparing', 'ready'], true)) {
        out(false, 'Parameter item_id atau status tidak valid.');
    }

    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, order_id, status FROM order_items WHERE id = ? LIMIT 1');
    $stmt->execute([$itemId]);
    $item = $stmt->fetch();

    if (!$item) {
        out(false, 'Item pesanan tidak ditemukan.');
    }
    if ($item['status'] === 'cancelled') {
        out(false, 'Item ini sudah dibatalkan oleh kasir.');
    }

    $upd = $pdo->prepare('UPDATE order_items SET status = ? WHERE id = ?');
    $upd->execute([$status, $itemId]);

    sync_order_overall_status($pdo, (int)$item['order_id']);

    out(true, 'Status item diperbarui menjadi ' . $status);
}

function handle_stock_toggle(array $in): void {
    $menuId = (int)($in['menu_id'] ?? 0);
    if ($menuId <= 0) {
        out(false, 'ID menu tidak valid.');
    }

    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, name, stock FROM menus WHERE id = ? LIMIT 1');
    $stmt->execute([$menuId]);
    $menu = $stmt->fetch();

    if (!$menu) {
        out(false, 'Menu tidak ditemukan.');
    }

    $upd = $pdo->prepare('UPDATE menus SET stock = 0 WHERE id = ?');
    $upd->execute([$menuId]);

    out(true, "Menu \"{$menu['name']}\" ditandai HABIS (stok = 0).");
}

function handle_kds_update(array $in): void {
    $mode = trim((string)($in['mode'] ?? 'item_update'));

    if ($mode === 'stock_toggle') {
        handle_stock_toggle($in);
        return;
    }

    if ($mode === 'all_ready') {
        $orderId = (int)($in['order_id'] ?? 0);
        $div = strtolower(trim((string)($in['division'] ?? '')));
        if ($orderId <= 0 || !in_array($div, ['bar', 'dapur'], true)) {
            out(false, 'Parameter order_id atau division tidak valid.');
        }

        $pdo = db();
        $upd = $pdo->prepare("
            UPDATE order_items
            SET status = 'ready'
            WHERE order_id = ? AND division = ? AND status <> 'cancelled'
        ");
        $upd->execute([$orderId, $div]);

        sync_order_overall_status($pdo, $orderId);
        out(true, 'Semua item divisi ' . strtoupper($div) . ' ditandai siap.');
        return;
    }

    handle_item_update($in);
}