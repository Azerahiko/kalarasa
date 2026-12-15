<?php
// FILE: db.php

define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'kalarasa');
define('DB_USER', 'root');
define('DB_PASS', '');

// Sumber kebenaran opsi & harga tambahan (validasi server-side)
const OPTIONS = [
    'minuman' => [
        'Kemanisan' => [
            'type' => 'single',
            'required' => true,
            'choices' => [
                'Normal' => 0,
                'Less sugar' => 0,
            ],
        ],
        'Es' => [
            'type' => 'single',
            'required' => true,
            'choices' => [
                'Normal' => 0,
                'Less ice' => 0,
                'No ice' => 0,
            ],
        ],
        'Ukuran' => [
            'type' => 'single',
            'required' => true,
            'choices' => [
                'Regular' => 0,
                'Large' => 5000,
            ],
        ],
        'Topping' => [
            'type' => 'multi',
            'required' => false,
            'choices' => [
                'Boba' => 5000,
                'Cheese foam' => 6000,
            ],
        ],
    ],
    'makanan' => [
        'Level pedas' => [
            'type' => 'single',
            'required' => true,
            'choices' => [
                '0' => 0,
                '1' => 0,
                '2' => 0,
                '3' => 0,
            ],
        ],
    ],
];

function db(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        $dsn = 'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4';
        $pdo = new PDO($dsn, DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]);
    }
    return $pdo;
}

function ensure_default_users(PDO $pdo): void {
    static $seeded = false;
    if ($seeded) {
        return;
    }
    $seeded = true;

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS users (
          id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
          username VARCHAR(40) NOT NULL UNIQUE,
          name VARCHAR(80) NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          role ENUM('owner', 'kasir', 'bar', 'dapur') NOT NULL,
          is_active TINYINT(1) NOT NULL DEFAULT 1,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $count = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
    if ($count === 0) {
        $defaults = [
            ['owner', 'Pemilik Kala Rasa', 'owner123', 'owner'],
            ['kasir', 'Kasir Utama', 'kasir123', 'kasir'],
            ['bar', 'Barista Bar', 'bar123', 'bar'],
            ['dapur', 'Chef Dapur', 'dapur123', 'dapur'],
        ];
        $ins = $pdo->prepare('INSERT INTO users (username, name, password_hash, role) VALUES (?, ?, ?, ?)');
        foreach ($defaults as [$u, $n, $pw, $r]) {
            $ins->execute([$u, $n, password_hash($pw, PASSWORD_DEFAULT), $r]);
        }
    }
}