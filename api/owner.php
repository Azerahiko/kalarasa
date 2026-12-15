<?php
// FILE: api/owner.php

function ensure_owner_tables(PDO $pdo): void {
    static $done = false;
    if ($done) return;
    $done = true;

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

function handle_owner_dashboard(array $in): void {
    $from = trim((string)($in['from'] ?? date('Y-m-d')));
    $to = trim((string)($in['to'] ?? date('Y-m-d')));

    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $from) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $to)) {
        out(false, 'Format tanggal harus YYYY-MM-DD.');
    }

    $startDt = $from . ' 00:00:00';
    $endDt = $to . ' 23:59:59';

    $pdo = db();
    ensure_owner_tables($pdo);

    // 1. Ringkasan Omzet (Hanya order lunas)
    $stmtSum = $pdo->prepare("
        SELECT
            COALESCE(SUM(total), 0) AS net_revenue,
            COALESCE(SUM(discount), 0) AS total_discount,
            COUNT(*) AS order_count,
            COALESCE(ROUND(AVG(total)), 0) AS avg_order
        FROM orders
        WHERE payment_status = 'paid'
          AND created_at BETWEEN ? AND ?
    ");
    $stmtSum->execute([$startDt, $endDt]);
    $summary = $stmtSum->fetch();

    // Agregasi Void pada periode
    $stmtVoidSum = $pdo->prepare("
        SELECT
            COUNT(*) AS void_count,
            COALESCE(SUM(void_amount), 0) AS void_amount
        FROM voids
        WHERE created_at BETWEEN ? AND ?
    ");
    $stmtVoidSum->execute([$startDt, $endDt]);
    $voidSum = $stmtVoidSum->fetch();

    $summary['void_count'] = (int)($voidSum['void_count'] ?? 0);
    $summary['void_amount'] = (int)($voidSum['void_amount'] ?? 0);

    // 2. Omzet per Hari
    $stmtDaily = $pdo->prepare("
        SELECT
            DATE(created_at) AS day,
            COUNT(*) AS orders,
            COALESCE(SUM(total), 0) AS revenue
        FROM orders
        WHERE payment_status = 'paid'
          AND created_at BETWEEN ? AND ?
        GROUP BY DATE(created_at)
        ORDER BY day ASC
    ");
    $stmtDaily->execute([$startDt, $endDt]);
    $dailyRevenue = $stmtDaily->fetchAll();

    // 3. 5 Menu Terlaris (dari order lunas & item non-batal)
    $stmtTop = $pdo->prepare("
        SELECT
            oi.menu_id,
            oi.menu_name,
            SUM(oi.qty) AS total_qty,
            SUM(oi.subtotal) AS total_sales
        FROM order_items oi
        INNER JOIN orders o ON o.id = oi.order_id
        WHERE o.payment_status = 'paid'
          AND oi.status <> 'cancelled'
          AND o.created_at BETWEEN ? AND ?
        GROUP BY oi.menu_id, oi.menu_name
        ORDER BY total_qty DESC, total_sales DESC
        LIMIT 5
    ");
    $stmtTop->execute([$startDt, $endDt]);
    $topMenus = $stmtTop->fetchAll();

    // 4. Perbandingan Dine-in vs Take-away
    $stmtChan = $pdo->prepare("
        SELECT
            order_type,
            COUNT(*) AS orders,
            COALESCE(SUM(total), 0) AS revenue
        FROM orders
        WHERE payment_status = 'paid'
          AND created_at BETWEEN ? AND ?
        GROUP BY order_type
    ");
    $stmtChan->execute([$startDt, $endDt]);
    $channels = $stmtChan->fetchAll();

    // 5. Omzet per Metode Bayar
    $stmtPay = $pdo->prepare("
        SELECT
            payment_method,
            COUNT(*) AS orders,
            COALESCE(SUM(total), 0) AS revenue
        FROM orders
        WHERE payment_status = 'paid'
          AND created_at BETWEEN ? AND ?
        GROUP BY payment_method
        ORDER BY revenue DESC
    ");
    $stmtPay->execute([$startDt, $endDt]);
    $paymentMethods = $stmtPay->fetchAll();

    // 6. Riwayat Void pada periode
    $stmtVoids = $pdo->prepare("
        SELECT id, order_code, item_name, qty, void_amount, reason, created_at
        FROM voids
        WHERE created_at BETWEEN ? AND ?
        ORDER BY created_at DESC, id DESC
        LIMIT 50
    ");
    $stmtVoids->execute([$startDt, $endDt]);
    $voids = $stmtVoids->fetchAll();

    // 7. Rating rata-rata & 5 Ulasan Terbaru
    $stmtRateAvg = $pdo->prepare("
        SELECT
            COALESCE(AVG(stars), 0) AS avg_stars,
            COUNT(*) AS total_reviews
        FROM ratings
    ");
    $stmtRateAvg->execute();
    $rateMeta = $stmtRateAvg->fetch();

    $stmtRateRecent = $pdo->prepare("
        SELECT r.stars, r.comment, r.created_at, o.code
        FROM ratings r
        INNER JOIN orders o ON o.id = r.order_id
        ORDER BY r.created_at DESC, r.id DESC
        LIMIT 5
    ");
    $stmtRateRecent->execute();
    $recentRatings = $stmtRateRecent->fetchAll();

    // 8. Daftar Stok Kritis (stok <= stock_min)
    $stmtStock = $pdo->prepare("
        SELECT id, name, category, division, stock, stock_min, is_active
        FROM menus
        WHERE stock <= stock_min
        ORDER BY stock ASC, name ASC
    ");
    $stmtStock->execute();
    $lowStocks = $stmtStock->fetchAll();

    out(true, 'Laporan owner dimuat', [
        'period' => ['from' => $from, 'to' => $to],
        'summary' => $summary,
        'daily_revenue' => $dailyRevenue,
        'top_menus' => $topMenus,
        'channels' => $channels,
        'payment_methods' => $paymentMethods,
        'voids' => $voids,
        'ratings' => [
            'avg_stars' => (float)($rateMeta['avg_stars'] ?? 0),
            'total_reviews' => (int)($rateMeta['total_reviews'] ?? 0),
            'recent' => $recentRatings,
        ],
        'low_stocks' => $lowStocks,
    ]);
}

function handle_owner_menu_save(array $in): void {
    $mode = trim((string)($in['mode'] ?? 'stock_update'));
    $menuId = (int)($in['menu_id'] ?? $in['id'] ?? 0);

    if ($menuId <= 0) {
        out(false, 'ID menu tidak valid.');
    }

    $pdo = db();

    if ($mode === 'stock_update') {
        $stock = (int)($in['stock'] ?? -1);
        if ($stock < 0) {
            out(false, 'Nilai stok harus 0 atau lebih.');
        }

        $stmt = $pdo->prepare('SELECT id, name FROM menus WHERE id = ? LIMIT 1');
        $stmt->execute([$menuId]);
        $menu = $stmt->fetch();
        if (!$menu) {
            out(false, 'Menu tidak ditemukan.');
        }

        $upd = $pdo->prepare('UPDATE menus SET stock = ? WHERE id = ?');
        $upd->execute([$stock, $menuId]);

        out(true, "Stok \"{$menu['name']}\" diperbarui menjadi {$stock}.");
        return;
    }

    out(false, 'Mode penyimpanan menu tidak dikenali.');
}

function handle_owner_menu_del(array $in): void {
    $menuId = (int)($in['menu_id'] ?? $in['id'] ?? 0);
    if ($menuId <= 0) {
        out(false, 'ID menu tidak valid.');
    }

    $pdo = db();
    $upd = $pdo->prepare('UPDATE menus SET is_active = 0 WHERE id = ?');
    $upd->execute([$menuId]);
    out(true, 'Menu dinonaktifkan.');
}

function handle_owner_voucher(array $in): void {
    out(false, 'Fitur manajemen voucher belum digunakan.');
}