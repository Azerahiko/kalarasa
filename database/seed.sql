-- FILE: database/seed.sql
USE kalarasa;

INSERT INTO menus (name, category, division, price, stock, stock_min, is_active) VALUES
-- 6 Minuman (Divisi Bar)
('Kopi Susu Kala Rasa', 'minuman', 'bar', 22000, 30, 5, 1),
('Americano Dingin', 'minuman', 'bar', 18000, 28, 5, 1),
('Caramel Macchiato', 'minuman', 'bar', 28000, 25, 5, 1),
('Matcha Latte Uji', 'minuman', 'bar', 26000, 24, 5, 1),
('Lychee Tea Segar', 'minuman', 'bar', 20000, 26, 5, 1),
('Cokelat Hazelnut', 'minuman', 'bar', 25000, 22, 5, 1),

-- 6 Makanan (Divisi Dapur)
('Nasi Goreng Kampung Spesial', 'makanan', 'dapur', 35000, 25, 5, 1),
('Ayam Geprek Sambal Matah', 'makanan', 'dapur', 32000, 24, 5, 1),
('Spaghetti Aglio Olio Tuna', 'makanan', 'dapur', 38000, 20, 5, 1),
('Rice Bowl Beef Teriyaki', 'makanan', 'dapur', 42000, 22, 5, 1),
('Kentang Goreng Truffle', 'makanan', 'dapur', 24000, 30, 5, 1),
('Pisang Bakar Cokelat Keju', 'makanan', 'dapur', 22000, 25, 5, 1);

-- 1 Voucher Manual
INSERT INTO vouchers (code, type, value, min_spend, quota, used_count, is_active) VALUES
('PROMO10', 'percent', 10, 30000, 500, 0, 1);