-- FILE: database/schema.sql
CREATE DATABASE IF NOT EXISTS kalarasa CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE kalarasa;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS game_scores;
DROP TABLE IF EXISTS ratings;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS vouchers;
DROP TABLE IF EXISTS menus;
SET FOREIGN_KEY_CHECKS = 1;

-- 1. Tabel Menu
CREATE TABLE menus (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  category ENUM('minuman', 'makanan') NOT NULL,
  division ENUM('bar', 'dapur') NOT NULL,
  price INT UNSIGNED NOT NULL,
  stock INT NOT NULL DEFAULT 0,
  stock_min INT NOT NULL DEFAULT 5,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Tabel Voucher
CREATE TABLE vouchers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,
  type ENUM('percent', 'fixed') NOT NULL DEFAULT 'percent',
  value INT UNSIGNED NOT NULL,
  min_spend INT UNSIGNED NOT NULL DEFAULT 0,
  quota INT UNSIGNED NOT NULL DEFAULT 100,
  used_count INT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Tabel Pesanan (Orders)
CREATE TABLE orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(24) NOT NULL UNIQUE,
  table_no TINYINT UNSIGNED NOT NULL DEFAULT 0,
  order_type ENUM('dine_in', 'take_away') NOT NULL DEFAULT 'dine_in',
  customer_name VARCHAR(80) NOT NULL DEFAULT 'Pelanggan',
  subtotal INT UNSIGNED NOT NULL DEFAULT 0,
  discount INT UNSIGNED NOT NULL DEFAULT 0,
  total INT UNSIGNED NOT NULL DEFAULT 0,
  voucher_code VARCHAR(32) DEFAULT NULL,
  payment_method ENUM('cash', 'qris', 'debit') DEFAULT NULL,
  payment_status ENUM('unpaid', 'paid') NOT NULL DEFAULT 'unpaid',
  status ENUM('pending', 'processing', 'ready', 'completed', 'cancelled') NOT NULL DEFAULT 'pending',
  notes VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_orders_code (code),
  INDEX idx_orders_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Tabel Item Pesanan
CREATE TABLE order_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL,
  menu_id INT UNSIGNED NOT NULL,
  menu_name VARCHAR(100) NOT NULL,
  division ENUM('bar', 'dapur') NOT NULL,
  qty SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  base_price INT UNSIGNED NOT NULL,
  options_json TEXT DEFAULT NULL,
  options_price INT UNSIGNED NOT NULL DEFAULT 0,
  unit_price INT UNSIGNED NOT NULL,
  subtotal INT UNSIGNED NOT NULL,
  note VARCHAR(160) DEFAULT NULL,
  status ENUM('queued', 'preparing', 'ready', 'served') NOT NULL DEFAULT 'queued',
  INDEX idx_order_items_status (status),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  CONSTRAINT fk_items_menu FOREIGN KEY (menu_id) REFERENCES menus(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Tabel Rating & Ulasan
CREATE TABLE ratings (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NOT NULL UNIQUE,
  stars TINYINT UNSIGNED NOT NULL,
  comment VARCHAR(255) DEFAULT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_ratings_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Tabel Skor Game Memory Card
CREATE TABLE game_scores (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_code VARCHAR(24) DEFAULT NULL,
  player_name VARCHAR(60) NOT NULL DEFAULT 'Tamu',
  moves SMALLINT UNSIGNED NOT NULL,
  time_sec SMALLINT UNSIGNED NOT NULL,
  score INT UNSIGNED NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;