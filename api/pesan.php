<?php
// FILE: api/pesan.php

function handle_menu_list(array $in): void {
    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, name, category, division, price, stock, stock_min, is_active FROM menus ORDER BY category ASC, id ASC');
    $stmt->execute();
    $rows = $stmt->fetchAll();
    out(true, 'Daftar menu dimuat', $rows);
}

function evaluate_voucher(PDO $pdo, string $code, int $subtotal): array {
    $code = strtoupper(trim($code));
    if ($code === '') {
        return ['valid' => false, 'msg' => 'Kode voucher kosong.', 'discount' => 0, 'voucher' => null];
    }

    $stmt = $pdo->prepare('SELECT * FROM vouchers WHERE code = ? AND is_active = 1 LIMIT 1');
    $stmt->execute([$code]);
    $v = $stmt->fetch();

    if (!$v) {
        return ['valid' => false, 'msg' => 'Kode voucher tidak ditemukan atau nonaktif.', 'discount' => 0, 'voucher' => null];
    }
    if ((int)$v['used_count'] >= (int)$v['quota']) {
        return ['valid' => false, 'msg' => 'Kuota voucher sudah habis.', 'discount' => 0, 'voucher' => null];
    }
    if ($subtotal < (int)$v['min_spend']) {
        return [
            'valid' => false,
            'msg' => 'Minimal belanja Rp ' . number_format((int)$v['min_spend'], 0, ',', '.') . ' untuk voucher ini.',
            'discount' => 0,
            'voucher' => null,
        ];
    }

    $discount = 0;
    if ($v['type'] === 'percent') {
        $discount = (int)round($subtotal * ((int)$v['value'] / 100));
    } else {
        $discount = (int)$v['value'];
    }
    if ($discount > $subtotal) {
        $discount = $subtotal;
    }

    return [
        'valid' => true,
        'msg' => 'Voucher ' . $code . ' berhasil diterapkan!',
        'discount' => $discount,
        'voucher' => $v,
    ];
}

function handle_voucher_check(array $in): void {
    $code = strtoupper(trim((string)($in['code'] ?? '')));
    $subtotal = max(0, (int)($in['subtotal'] ?? 0));

    $pdo = db();
    $res = evaluate_voucher($pdo, $code, $subtotal);
    if (!$res['valid']) {
        out(false, $res['msg'], null);
    }

    out(true, $res['msg'], [
        'code' => $code,
        'discount' => $res['discount'],
        'min_spend' => (int)$res['voucher']['min_spend'],
    ]);
}

function validate_and_price_options(string $category, $rawOptions): array {
    $catSpec = OPTIONS[$category] ?? [];
    $inputOpts = is_array($rawOptions) ? $rawOptions : [];
    $sanitized = [];
    $extraPrice = 0;

    foreach ($catSpec as $groupName => $spec) {
        $type = $spec['type'];
        $required = !empty($spec['required']);
        $choices = $spec['choices'] ?? [];
        $val = $inputOpts[$groupName] ?? null;

        if ($type === 'single') {
            $chosen = is_scalar($val) ? (string)$val : '';
            if ($chosen === '' || !array_key_exists($chosen, $choices)) {
                if ($required) {
                    return ['ok' => false, 'msg' => "Opsi '$groupName' wajib dipilih dan harus valid."];
                }
                continue;
            }
            $sanitized[$groupName] = $chosen;
            $extraPrice += (int)$choices[$chosen];
        } else {
            $list = is_array($val) ? $val : [];
            $validList = [];
            foreach ($list as $item) {
                $itemStr = is_scalar($item) ? (string)$item : '';
                if ($itemStr !== '' && array_key_exists($itemStr, $choices) && !in_array($itemStr, $validList, true)) {
                    $validList[] = $itemStr;
                    $extraPrice += (int)$choices[$itemStr];
                }
            }
            if ($required && count($validList) === 0) {
                return ['ok' => false, 'msg' => "Opsi '$groupName' wajib dipilih minimal satu."];
            }
            if (count($validList) > 0) {
                $sanitized[$groupName] = $validList;
            }
        }
    }

    return [
        'ok' => true,
        'options' => $sanitized,
        'extra_price' => $extraPrice,
    ];
}

function generate_unique_order_code(PDO $pdo): string {
    $datePart = date('ymd');
    $letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

    for ($attempt = 0; $attempt < 15; $attempt++) {
        $stmt = $pdo->prepare("SELECT COUNT(*) FROM orders WHERE DATE(created_at) = CURDATE()");
        $stmt->execute();
        $seq = (int)$stmt->fetchColumn() + 1 + $attempt;
        $numPart = str_pad((string)$seq, 3, '0', STR_PAD_LEFT);

        $randLetters = '';
        for ($i = 0; $i < 3; $i++) {
            $randLetters .= $letters[random_int(0, strlen($letters) - 1)];
        }

        $code = "KR-{$datePart}-{$numPart}{$randLetters}";
        $chk = $pdo->prepare('SELECT id FROM orders WHERE code = ? LIMIT 1');
        $chk->execute([$code]);
        if (!$chk->fetch()) {
            return $code;
        }
    }

    return 'KR-' . $datePart . '-' . strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
}

function handle_order_create(array $in): void {
    $orderType = ($in['order_type'] ?? 'dine_in') === 'take_away' ? 'take_away' : 'dine_in';
    $tableNo = (int)($in['table_no'] ?? 0);
    $customerName = trim((string)($in['customer_name'] ?? ''));
    $voucherCode = strtoupper(trim((string)($in['voucher_code'] ?? '')));
    $items = $in['items'] ?? [];

    if ($orderType === 'dine_in') {
        if ($tableNo < 1 || $tableNo > 20) {
            out(false, 'Nomor meja harus antara 1 sampai 20.');
        }
        if ($customerName === '') {
            $customerName = 'Meja ' . $tableNo;
        }
    } else {
        $tableNo = 0;
        if ($customerName === '') {
            out(false, 'Nama pelanggan wajib diisi untuk pesanan Take-away.');
        }
    }

    if (!is_array($items) || count($items) === 0) {
        out(false, 'Keranjang pesanan tidak boleh kosong.');
    }

    $pdo = db();

    try {
        $pdo->beginTransaction();

        // Hitung kebutuhan total stok per menu_id & kunci baris menu FOR UPDATE
        $requestedQtyByMenu = [];
        foreach ($items as $item) {
            $menuId = (int)($item['menu_id'] ?? 0);
            $qty = (int)($item['qty'] ?? 0);
            if ($menuId <= 0 || $qty <= 0) {
                $pdo->rollBack();
                out(false, 'Item atau jumlah pesanan tidak valid.');
            }
            $requestedQtyByMenu[$menuId] = ($requestedQtyByMenu[$menuId] ?? 0) + $qty;
        }

        $menuIds = array_keys($requestedQtyByMenu);
        sort($menuIds); // Hindari deadlock dengan urutan lock konsisten

        $lockedMenus = [];
        $stockErrors = [];
        $stmtLock = $pdo->prepare('SELECT id, name, category, division, price, stock, is_active FROM menus WHERE id = ? FOR UPDATE');

        foreach ($menuIds as $mId) {
            $stmtLock->execute([$mId]);
            $menuRow = $stmtLock->fetch();
            if (!$menuRow || (int)$menuRow['is_active'] === 0) {
                $name = $menuRow ? $menuRow['name'] : "ID #$mId";
                $stockErrors[] = "$name tidak tersedia / nonaktif";
                continue;
            }
            $need = $requestedQtyByMenu[$mId];
            $avail = (int)$menuRow['stock'];
            if ($avail < $need) {
                $stockErrors[] = "{$menuRow['name']} (sisa stok: {$avail}, diminta: {$need})";
            }
            $lockedMenus[$mId] = $menuRow;
        }

        if (!empty($stockErrors)) {
            $pdo->rollBack();
            out(false, 'Stok tidak mencukupi: ' . implode('; ', $stockErrors));
        }

        // Validasi opsi & hitung ulang seluruh harga di server
        $preparedItems = [];
        $subtotal = 0;

        foreach ($items as $item) {
            $menuId = (int)$item['menu_id'];
            $qty = (int)$item['qty'];
            $note = mb_substr(trim((string)($item['note'] ?? '')), 0, 160);
            $menuRow = $lockedMenus[$menuId];

            $optCheck = validate_and_price_options($menuRow['category'], $item['options'] ?? []);
            if (!$optCheck['ok']) {
                $pdo->rollBack();
                out(false, $menuRow['name'] . ': ' . $optCheck['msg']);
            }

            $basePrice = (int)$menuRow['price'];
            $optPrice = (int)$optCheck['extra_price'];
            $unitPrice = $basePrice + $optPrice;
            $lineSubtotal = $unitPrice * $qty;
            $subtotal += $lineSubtotal;

            $preparedItems[] = [
                'menu_id' => $menuId,
                'menu_name' => $menuRow['name'],
                'division' => $menuRow['division'],
                'qty' => $qty,
                'base_price' => $basePrice,
                'options_json' => json_encode($optCheck['options'], JSON_UNESCAPED_UNICODE),
                'options_price' => $optPrice,
                'unit_price' => $unitPrice,
                'subtotal' => $lineSubtotal,
                'note' => $note !== '' ? $note : null,
            ];
        }

        // Validasi voucher jika ada
        $discount = 0;
        $appliedCode = null;
        if ($voucherCode !== '') {
            $vCheck = evaluate_voucher($pdo, $voucherCode, $subtotal);
            if (!$vCheck['valid']) {
                $pdo->rollBack();
                out(false, $vCheck['msg']);
            }
            $discount = $vCheck['discount'];
            $appliedCode = $voucherCode;

            $stmtUseV = $pdo->prepare('UPDATE vouchers SET used_count = used_count + 1 WHERE id = ?');
            $stmtUseV->execute([(int)$vCheck['voucher']['id']]);
        }

        $total = max(0, $subtotal - $discount);
        $orderCode = generate_unique_order_code($pdo);

        // Simpan header order
        $stmtOrder = $pdo->prepare(
            'INSERT INTO orders (code, table_no, order_type, customer_name, subtotal, discount, total, voucher_code, payment_status, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmtOrder->execute([
            $orderCode,
            $tableNo,
            $orderType,
            mb_substr($customerName, 0, 80),
            $subtotal,
            $discount,
            $total,
            $appliedCode,
            'unpaid',
            'pending',
        ]);
        $orderId = (int)$pdo->lastInsertId();

        // Simpan snapshot item & kurangi stok menu
        $stmtItem = $pdo->prepare(
            'INSERT INTO order_items (order_id, menu_id, menu_name, division, qty, base_price, options_json, options_price, unit_price, subtotal, note, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmtStock = $pdo->prepare('UPDATE menus SET stock = stock - ? WHERE id = ?');

        foreach ($preparedItems as $pi) {
            $stmtItem->execute([
                $orderId,
                $pi['menu_id'],
                $pi['menu_name'],
                $pi['division'],
                $pi['qty'],
                $pi['base_price'],
                $pi['options_json'],
                $pi['options_price'],
                $pi['unit_price'],
                $pi['subtotal'],
                $pi['note'],
                'queued',
            ]);
            $stmtStock->execute([$pi['qty'], $pi['menu_id']]);
        }

        $pdo->commit();

        out(true, 'Pesanan berhasil dibuat!', [
            'code' => $orderCode,
            'total' => $total,
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        out(false, 'Gagal memproses pesanan: ' . $e->getMessage(), null, 500);
    }
}

function handle_order_status(array $in): void {
    $code = strtoupper(trim((string)($in['code'] ?? '')));
    if ($code === '') {
        out(false, 'Kode pesanan wajib disertakan.');
    }

    $pdo = db();
    $stmt = $pdo->prepare('SELECT * FROM orders WHERE code = ? LIMIT 1');
    $stmt->execute([$code]);
    $order = $stmt->fetch();

    if (!$order) {
        out(false, 'Pesanan dengan kode tersebut tidak ditemukan.');
    }

    $stmtItems = $pdo->prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC');
    $stmtItems->execute([(int)$order['id']]);
    $items = $stmtItems->fetchAll();

    $stmtRating = $pdo->prepare('SELECT stars, comment, created_at FROM ratings WHERE order_id = ? LIMIT 1');
    $stmtRating->execute([(int)$order['id']]);
    $rating = $stmtRating->fetch() ?: null;

    out(true, 'Status pesanan dimuat', [
        'order' => $order,
        'items' => $items,
        'rating' => $rating,
    ]);
}

function handle_order_rating(array $in): void {
    $code = strtoupper(trim((string)($in['code'] ?? '')));
    $stars = (int)($in['stars'] ?? 0);
    $comment = mb_substr(trim((string)($in['comment'] ?? '')), 0, 255);

    if ($code === '' || $stars < 1 || $stars > 5) {
        out(false, 'Kode pesanan dan rating bintang (1-5) wajib diisi.');
    }

    $pdo = db();
    $stmt = $pdo->prepare('SELECT id, payment_status, status FROM orders WHERE code = ? LIMIT 1');
    $stmt->execute([$code]);
    $order = $stmt->fetch();

    if (!$order) {
        out(false, 'Pesanan tidak ditemukan.');
    }
    if ($order['payment_status'] !== 'paid') {
        out(false, 'Ulasan hanya dapat diberikan setelah pesanan lunas.');
    }

    $chk = $pdo->prepare('SELECT id FROM ratings WHERE order_id = ? LIMIT 1');
    $chk->execute([(int)$order['id']]);
    if ($chk->fetch()) {
        out(false, 'Anda sudah memberikan ulasan untuk pesanan ini.');
    }

    $ins = $pdo->prepare('INSERT INTO ratings (order_id, stars, comment) VALUES (?, ?, ?)');
    $ins->execute([
        (int)$order['id'],
        $stars,
        $comment !== '' ? $comment : null,
    ]);

    out(true, 'Terima kasih atas ulasan Anda!', [
        'stars' => $stars,
        'comment' => $comment,
    ]);
}