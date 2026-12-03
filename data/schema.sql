CREATE DATABASE IF NOT EXISTS food_delivery_db;
USE food_delivery_db;

CREATE TABLE IF NOT EXISTS Users (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('customer', 'employee', 'manager') NOT NULL DEFAULT 'customer',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    stripe_customer_id VARCHAR(255) UNIQUE NULL,
    address VARCHAR(255) NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE
);

-- Add the saved address column when upgrading an existing database,
-- the same way the image column is added below.
SET @address_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'Users'
      AND COLUMN_NAME = 'address'
);
SET @add_address_column_sql = IF(
    @address_column_exists = 0,
    'ALTER TABLE Users ADD COLUMN address VARCHAR(255) NULL',
    'SELECT 1'
);
PREPARE add_address_column_statement FROM @add_address_column_sql;
EXECUTE add_address_column_statement;
DEALLOCATE PREPARE add_address_column_statement;

-- Add the active column when upgrading an existing database. Deleting an account
-- turns it off instead of removing it, so its past orders and payments stay in the records.
SET @active_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'Users'
      AND COLUMN_NAME = 'active'
);
SET @add_active_column_sql = IF(
    @active_column_exists = 0,
    'ALTER TABLE Users ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE',
    'SELECT 1'
);
PREPARE add_active_column_statement FROM @add_active_column_sql;
EXECUTE add_active_column_statement;
DEALLOCATE PREPARE add_active_column_statement;

-- Test accounts, so everyone (and the TA) gets the same ones when the server starts.
-- They all use the password 12345678, which is only for testing on your own computer.
-- An account that already exists keeps its password. employee1 and manager1 always get
-- their roles, in case someone registered them before this was here, and all four are
-- turned back on in case one was deleted while testing.
SET @test_password = '$2b$10$4THOR/N34/6OdefmCVxR7e1BCVwh.RP52VdLBoHsKUEoyKjOWmoD.';
INSERT INTO Users (name, email, password_hash, role)
SELECT 'Customer One', 'customer1@gmail.com', @test_password, 'customer'
WHERE NOT EXISTS (SELECT 1 FROM Users WHERE email = 'customer1@gmail.com');
INSERT INTO Users (name, email, password_hash, role)
SELECT 'Customer Two', 'customer2@gmail.com', @test_password, 'customer'
WHERE NOT EXISTS (SELECT 1 FROM Users WHERE email = 'customer2@gmail.com');
INSERT INTO Users (name, email, password_hash, role)
SELECT 'Employee One', 'employee1@gmail.com', @test_password, 'employee'
WHERE NOT EXISTS (SELECT 1 FROM Users WHERE email = 'employee1@gmail.com');
INSERT INTO Users (name, email, password_hash, role)
SELECT 'Manager One', 'manager1@gmail.com', @test_password, 'manager'
WHERE NOT EXISTS (SELECT 1 FROM Users WHERE email = 'manager1@gmail.com');
UPDATE Users SET role = 'employee' WHERE email = 'employee1@gmail.com';
UPDATE Users SET role = 'manager' WHERE email = 'manager1@gmail.com';
UPDATE Users SET active = TRUE
WHERE email IN ('customer1@gmail.com', 'customer2@gmail.com', 'employee1@gmail.com', 'manager1@gmail.com');

CREATE TABLE IF NOT EXISTS Products (
    product_id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    category VARCHAR(100) NOT NULL DEFAULT 'Other',
    description TEXT NULL,
    image_url VARCHAR(500) NULL,
    price DECIMAL(10,2) NOT NULL,
    weight DECIMAL(8,2) NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS Inventory (
    inventory_id INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL UNIQUE,
    quantity INT NOT NULL DEFAULT 0,
    reorder_level INT NOT NULL DEFAULT 10,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (product_id) REFERENCES Products(product_id)
        ON DELETE CASCADE
);

-- Add the image column when upgrading an existing database. The conditional
-- statement keeps this script safe to run repeatedly in MySQL Workbench.
SET @image_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'Products'
      AND COLUMN_NAME = 'image_url'
);
SET @add_image_column_sql = IF(
    @image_column_exists = 0,
    'ALTER TABLE Products ADD COLUMN image_url VARCHAR(500) NULL AFTER description',
    'SELECT 1'
);
PREPARE add_image_column_statement FROM @add_image_column_sql;
EXECUTE add_image_column_statement;
DEALLOCATE PREPARE add_image_column_statement;

CREATE TABLE IF NOT EXISTS Orders (
    order_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    subtotal DECIMAL(10,2) NOT NULL,
    total_weight DECIMAL(8,2) NOT NULL,
    delivery_fee DECIMAL(10,2) NOT NULL,
    tax_amount DECIMAL(10,2) NOT NULL,
    total_price DECIMAL(10,2) NOT NULL,
    delivery_address VARCHAR(255) NOT NULL,
    delivery_lat DECIMAL(9,6) NOT NULL,
    delivery_lng DECIMAL(9,6) NOT NULL,
    status ENUM(
        'Pending', 'Preparing', 'Staged', 'Out for Delivery',
        'Delivered', 'Failed', 'Cancelled', 'Declined'
    ) NOT NULL DEFAULT 'Pending',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
);

-- Add the Declined status when upgrading an existing database. When a card is
-- declined, the order is still saved as Declined so managers can see who tried
-- and what was in the cart.
SET @declined_status_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'Orders'
      AND COLUMN_NAME = 'status'
      AND COLUMN_TYPE LIKE '%''Declined''%'
);
SET @add_declined_status_sql = IF(
    @declined_status_exists = 0,
    'ALTER TABLE Orders MODIFY COLUMN status ENUM(''Pending'', ''Preparing'', ''Staged'', ''Out for Delivery'', ''Delivered'', ''Failed'', ''Cancelled'', ''Declined'') NOT NULL DEFAULT ''Pending''',
    'SELECT 1'
);
PREPARE add_declined_status_statement FROM @add_declined_status_sql;
EXECUTE add_declined_status_statement;
DEALLOCATE PREPARE add_declined_status_statement;

CREATE TABLE IF NOT EXISTS OrderItems (
    order_item_id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    unit_weight DECIMAL(8,2) NOT NULL,
    packed_quantity INT NOT NULL DEFAULT 0,
    FOREIGN KEY (order_id) REFERENCES Orders(order_id)
        ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES Products(product_id)
);

-- Add packed_quantity when upgrading an existing database. It's how many of each item
-- an employee has packed so far, so leaving the packing page doesn't lose them.
SET @packed_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'OrderItems'
      AND COLUMN_NAME = 'packed_quantity'
);
SET @add_packed_column_sql = IF(
    @packed_column_exists = 0,
    'ALTER TABLE OrderItems ADD COLUMN packed_quantity INT NOT NULL DEFAULT 0',
    'SELECT 1'
);
PREPARE add_packed_column_statement FROM @add_packed_column_sql;
EXECUTE add_packed_column_statement;
DEALLOCATE PREPARE add_packed_column_statement;

CREATE TABLE IF NOT EXISTS Deliveries (
    delivery_id INT AUTO_INCREMENT PRIMARY KEY,
    delivery_status ENUM(
        'Planned', 'Out for Delivery', 'Completed', 'Failed'
    ) NOT NULL DEFAULT 'Planned',
    route_information TEXT NULL,
    total_weight DECIMAL(8,2) NOT NULL,
    order_count INT NOT NULL,
    estimated_duration INT NULL,
    total_distance DECIMAL(10,2) NULL,
    departure_time DATETIME NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    robot VARCHAR(20) NULL
);

-- Add the robot column when upgrading an existing database
SET @robot_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'Deliveries'
      AND COLUMN_NAME = 'robot'
);
SET @add_robot_column_sql = IF(
    @robot_column_exists = 0,
    'ALTER TABLE Deliveries ADD COLUMN robot VARCHAR(20) NULL',
    'SELECT 1'
);
PREPARE add_robot_column_statement FROM @add_robot_column_sql;
EXECUTE add_robot_column_statement;
DEALLOCATE PREPARE add_robot_column_statement;

CREATE TABLE IF NOT EXISTS Transactions (
    transaction_id INT AUTO_INCREMENT PRIMARY KEY,
    order_id INT NULL,
    stripe_transaction_id VARCHAR(255) NOT NULL UNIQUE,
    amount DECIMAL(10,2) NOT NULL,
    payment_status VARCHAR(50) NOT NULL,
    transaction_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (order_id) REFERENCES Orders(order_id)
        ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS DeliveryOrders (
    delivery_order_id INT AUTO_INCREMENT PRIMARY KEY,
    delivery_id INT NOT NULL,
    order_id INT NOT NULL UNIQUE,
    stop_sequence INT NULL,
    estimated_arrival DATETIME NULL,
    FOREIGN KEY (delivery_id) REFERENCES Deliveries(delivery_id)
        ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES Orders(order_id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS Notifications (
    notification_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    order_id INT NULL,
    message VARCHAR(255) NOT NULL,
    link VARCHAR(100) NULL,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
        ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES Orders(order_id)
        ON DELETE SET NULL
);

-- Add the link column when upgrading an existing database. It's the page a
-- notification opens when it's clicked, like #/orders.
SET @link_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'Notifications'
      AND COLUMN_NAME = 'link'
);
SET @add_link_column_sql = IF(
    @link_column_exists = 0,
    'ALTER TABLE Notifications ADD COLUMN link VARCHAR(100) NULL AFTER message',
    'SELECT 1'
);
PREPARE add_link_column_statement FROM @add_link_column_sql;
EXECUTE add_link_column_statement;
DEALLOCATE PREPARE add_link_column_statement;

-- Notifications saved before links existed were all about a customer's order,
-- so they open My Orders
UPDATE Notifications SET link = '#/orders' WHERE link IS NULL AND order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS Carts (
    cart_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL UNIQUE,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
        ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS CartItems (
    cart_item_id INT AUTO_INCREMENT PRIMARY KEY,
    cart_id INT NOT NULL,
    product_id INT NOT NULL,
    quantity INT NOT NULL,
    FOREIGN KEY (cart_id) REFERENCES Carts(cart_id)
        ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES Products(product_id),
    UNIQUE (cart_id, product_id)
);

CREATE TABLE IF NOT EXISTS PasswordResetTokens (
    token_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    token_hash VARCHAR(255) NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    FOREIGN KEY (user_id) REFERENCES Users(user_id)
        ON DELETE CASCADE
);

-- Seed products, but only into an empty table. The server runs this file every time it
-- starts, and managers can rename products, so checking by name would add the old name back.
SET @product_count = (SELECT COUNT(*) FROM Products);

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Organic Fuji Apples', 'Fruits',
       'Crisp, sweet apples sold by the pound.', 3.49, 1.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Bananas', 'Fruits',
       'Fresh bananas sold by the pound.', 1.29, 1.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Whole Milk', 'Dairy',
       'One gallon of whole milk.', 4.99, 8.60, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Large Brown Eggs', 'Dairy',
       'One dozen large brown eggs.', 4.49, 1.50, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Cheddar Cheese', 'Dairy',
       'Sharp cheddar cheese block.', 5.99, 0.50, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Chicken Breast', 'Meat',
       'Boneless, skinless chicken breast.', 8.99, 2.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Ground Beef', 'Meat',
       'Fresh ground beef for burgers and meals.', 7.99, 1.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Brown Rice', 'Pantry',
       'Long-grain brown rice.', 5.49, 2.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Spaghetti Pasta', 'Pantry',
       'Classic dried spaghetti pasta.', 2.49, 1.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Tomato Pasta Sauce', 'Pantry',
       'Traditional tomato sauce for pasta.', 3.29, 1.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Potato Chips', 'Snacks',
       'Crispy salted potato chips.', 3.99, 0.75, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Granola Bars', 'Snacks',
       'Chewy oat and honey granola bars.', 4.99, 0.75, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Orange Juice', 'Beverages',
       '100% orange juice.', 5.99, 6.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Bottled Water', 'Beverages',
       'Pack of purified bottled water.', 4.49, 12.00, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Frozen Cheese Pizza', 'Frozen Foods',
       'Four-cheese pizza ready to bake.', 6.99, 1.50, TRUE
FROM DUAL
WHERE @product_count = 0;

INSERT INTO Products (name, category, description, price, weight, active)
SELECT 'Frozen Mixed Vegetables', 'Frozen Foods',
       'Frozen mix of peas, carrots, corn, and green beans.', 3.49, 1.00, TRUE
FROM DUAL
WHERE @product_count = 0;

-- Add one inventory row for every seeded product.
INSERT INTO Inventory (product_id, quantity, reorder_level)
SELECT p.product_id,
       CASE p.name
           WHEN 'Organic Fuji Apples' THEN 120
           WHEN 'Bananas' THEN 80
           WHEN 'Whole Milk' THEN 40
           WHEN 'Large Brown Eggs' THEN 60
           WHEN 'Cheddar Cheese' THEN 35
           WHEN 'Chicken Breast' THEN 50
           WHEN 'Ground Beef' THEN 45
           WHEN 'Brown Rice' THEN 70
           WHEN 'Spaghetti Pasta' THEN 90
           WHEN 'Tomato Pasta Sauce' THEN 65
           WHEN 'Potato Chips' THEN 55
           WHEN 'Granola Bars' THEN 75
           WHEN 'Orange Juice' THEN 40
           WHEN 'Bottled Water' THEN 100
           WHEN 'Frozen Cheese Pizza' THEN 30
           WHEN 'Frozen Mixed Vegetables' THEN 45
       END AS quantity,
       CASE p.name
           WHEN 'Organic Fuji Apples' THEN 20
           WHEN 'Bananas' THEN 15
           WHEN 'Whole Milk' THEN 10
           ELSE 10
       END AS reorder_level
FROM Products p
LEFT JOIN Inventory i ON i.product_id = p.product_id
WHERE i.product_id IS NULL
  AND p.name IN (
      'Organic Fuji Apples', 'Bananas', 'Whole Milk', 'Large Brown Eggs',
      'Cheddar Cheese', 'Chicken Breast', 'Ground Beef', 'Brown Rice',
      'Spaghetti Pasta', 'Tomato Pasta Sauce', 'Potato Chips', 'Granola Bars',
      'Orange Juice', 'Bottled Water', 'Frozen Cheese Pizza',
      'Frozen Mixed Vegetables'
  );

-- Product images are stored as URLs so the catalog can display them without
-- adding binary files to the database. This fills in photos for new sample products,
-- for databases from before photos existed, and for the three old links we replaced.
-- Any other photo may have been set by a manager, so it's left alone.
UPDATE Products
SET image_url = CASE name
    WHEN 'Organic Fuji Apples' THEN 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?auto=format&fit=crop&w=800&q=80'
    WHEN 'Bananas' THEN 'https://images.unsplash.com/photo-1571771894821-ce9b6c11b08e?auto=format&fit=crop&w=800&q=80'
    WHEN 'Whole Milk' THEN 'https://images.unsplash.com/photo-1563636619-e9143da7973b?auto=format&fit=crop&w=800&q=80'
    WHEN 'Large Brown Eggs' THEN 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?auto=format&fit=crop&w=800&q=80'
    WHEN 'Cheddar Cheese' THEN 'https://images.unsplash.com/photo-1618164436241-4473940d1f5c?auto=format&fit=crop&w=800&q=80'
    WHEN 'Chicken Breast' THEN 'https://images.unsplash.com/photo-1604503468506-a8da13d82791?auto=format&fit=crop&w=800&q=80'
    WHEN 'Ground Beef' THEN 'https://images.unsplash.com/photo-1588347818036-558601350947?auto=format&fit=crop&w=800&q=80'
    WHEN 'Brown Rice' THEN 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=800&q=80'
    WHEN 'Spaghetti Pasta' THEN 'https://images.unsplash.com/photo-1551892374-ecf8754cf8b0?auto=format&fit=crop&w=800&q=80'
    WHEN 'Tomato Pasta Sauce' THEN 'https://www.gurkerl.at/cdn-cgi/image/f%3Dauto%2Cw%3D500%2Ch%3D500%2Cq%3D75/https%3A/cdn.gurkerl.at/images/grocery/products/17399/17399-1617882053333.jpg'
    WHEN 'Potato Chips' THEN 'https://images.unsplash.com/photo-1566478989037-eec170784d0b?auto=format&fit=crop&w=800&q=80'
    WHEN 'Granola Bars' THEN 'https://images.unsplash.com/photo-1598373182133-52452f7691ef?auto=format&fit=crop&w=800&q=80'
    WHEN 'Orange Juice' THEN 'https://images.unsplash.com/photo-1600271886742-f049cd451bba?auto=format&fit=crop&w=800&q=80'
    WHEN 'Bottled Water' THEN 'https://i5.walmartimages.com/asr/83568193-2418-40f0-8367-4fd80481e2f8_1.fc5284020d9e9b9bcd45d777a9e62bb5.jpeg?odnBg=ffffff&odnHeight=1000&odnWidth=1000'
    WHEN 'Frozen Cheese Pizza' THEN 'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=80'
    WHEN 'Frozen Mixed Vegetables' THEN 'https://d2lnr5mha7bycj.cloudfront.net/product-image/file/large_ccdf2909-c870-48af-913d-c3ca75b7c7c2.jpg'
    ELSE image_url
END
WHERE @product_count = 0
    OR @image_column_exists = 0
    OR image_url IN (
        'https://images.unsplash.com/photo-1472476442910-44a20e994a6c?auto=format&fit=crop&w=800&q=80',
        'https://images.unsplash.com/photo-1564419320461-6870880221ad?auto=format&fit=crop&w=800&q=80',
        'https://images.unsplash.com/photo-1587334206596-c0f9f7dccbe6?auto=format&fit=crop&w=800&q=80'
    );

SELECT
    p.product_id,
    p.name,
    p.category,
    p.description,
    p.image_url,
    p.price,
    p.weight,
    i.quantity,
    p.active
FROM Products p
JOIN Inventory i ON p.product_id = i.product_id;
