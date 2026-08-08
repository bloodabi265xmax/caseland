CREATE DATABASE IF NOT EXISTS cs_case_demo
CHARACTER SET utf8mb4
COLLATE utf8mb4_turkish_ci;

USE cs_case_demo;

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS openings;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS case_items;
DROP TABLE IF EXISTS items;
DROP TABLE IF EXISTS cases;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(30) NOT NULL UNIQUE,
    email VARCHAR(120) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    balance DECIMAL(12,2) NOT NULL DEFAULT 10000.00,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cases (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(255),
    price DECIMAL(12,2) NOT NULL,
    image VARCHAR(255) DEFAULT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    rarity VARCHAR(30) NOT NULL,
    value DECIMAL(12,2) NOT NULL,
    image VARCHAR(255) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE case_items (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    case_id INT UNSIGNED NOT NULL,
    item_id INT UNSIGNED NOT NULL,
    chance DECIMAL(8,4) NOT NULL,
    FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
    FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);

CREATE TABLE inventory (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    item_id INT UNSIGNED NOT NULL,
    obtained_from_case_id INT UNSIGNED DEFAULT NULL,
    obtained_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    sold_at TIMESTAMP NULL DEFAULT NULL,
    sold_value DECIMAL(12,2) DEFAULT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE,
    FOREIGN KEY (obtained_from_case_id) REFERENCES cases(id) ON DELETE SET NULL
);

CREATE TABLE openings (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    case_id INT UNSIGNED NOT NULL,
    item_id INT UNSIGNED NOT NULL,
    case_price DECIMAL(12,2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE,
    FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);

INSERT INTO cases (name, description, price) VALUES
('Başlangıç Kasası', 'Yeni oyuncular için uygun fiyatlı kasa.', 250),
('AK-47 Kasası', 'AK-47 temalı sanal kaplamalar.', 750),
('Premium Kasa', 'Nadir ürünler çıkarma ihtimali daha yüksek.', 2500);

INSERT INTO items (name, rarity, value) VALUES
('P250 | Kum Fırtınası', 'Mavi', 80),
('MP7 | Orman DDPAT', 'Mavi', 120),
('FAMAS | Hayalet', 'Mor', 300),
('M4A4 | Ejderha Kralı', 'Pembe', 900),
('AK-47 | Kırmızı Çizgi', 'Kırmızı', 2200),
('AWP | Asiimov', 'Kırmızı', 4500),
('Karambit | Fade', 'Altın', 15000),
('AK-47 | Seçkin Yapım', 'Mavi', 500),
('AK-47 | Frontside Misty', 'Mor', 1100),
('AK-47 | Neon Rider', 'Pembe', 2800),
('AK-47 | Fire Serpent', 'Kırmızı', 8500),
('M9 Bayonet | Doppler', 'Altın', 20000);

INSERT INTO case_items (case_id, item_id, chance) VALUES
(1, 1, 40.00),
(1, 2, 30.00),
(1, 3, 18.00),
(1, 4, 8.00),
(1, 5, 3.50),
(1, 7, 0.50);

INSERT INTO case_items (case_id, item_id, chance) VALUES
(2, 8, 45.00),
(2, 9, 28.00),
(2, 10, 17.00),
(2, 5, 7.00),
(2, 11, 2.50),
(2, 12, 0.50);

INSERT INTO case_items (case_id, item_id, chance) VALUES
(3, 3, 25.00),
(3, 4, 25.00),
(3, 5, 20.00),
(3, 6, 15.00),
(3, 11, 10.00),
(3, 7, 3.00),
(3, 12, 2.00);