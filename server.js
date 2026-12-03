const express = require('express');
const session = require('express-session');
const path = require('path');
const pool = require('./db');
const { initializeDatabase } = require('./db');
const { loginVerification, roleVerification } = require('./auth');
const { finishDueDeliveries } = require('./finish-deliveries');

const app = express();
const PORT = process.env.PORT || 3000;

const userRoutes = require('./routes/users');
const accountRoutes = require('./routes/accounts');
const cartRoutes = require('./routes/cart');
const employeeRoutes = require('./routes/employee');
const orderRoutes = require('./routes/orders');
const deliveryRoutes = require('./routes/deliveries');
const inventoryRoutes = require('./routes/inventory');
const productRoutes = require('./routes/products');
const transactionRoutes = require('./routes/transactions');
const notificationRoutes = require('./routes/notifications');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'development-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 30
  }
}));

app.get('/products', async (req, res) => {
  try {
    const [products] = await pool.query(`
      SELECT
        p.product_id,
        p.name,
        p.category,
        p.description,
        p.image_url,
        p.price,
        p.weight,
        p.active,
        i.quantity
      FROM Products AS p
      JOIN Inventory AS i
        ON p.product_id = i.product_id
      WHERE p.active = TRUE
    `);

    res.json(products);
  } catch (error) {
    console.error('Error loading products:', error);

    res.status(500).json({
      error: 'Failed to load products'
    });
  }
});

app.use('/', userRoutes);
// Deleting accounts, for anyone deleting their own and managers deleting others
app.use('/', accountRoutes);
app.use('/', cartRoutes);
app.use('/', orderRoutes);
app.use('/', deliveryRoutes);
app.use('/', productRoutes);
app.use('/', transactionRoutes);
app.use('/', notificationRoutes);
// Only employees and managers can get employee data.
// This is the real check, since anyone can open the page files in a browser.
app.use('/employee', loginVerification, roleVerification('employee', 'manager'), employeeRoutes);

// Stock for employees and managers. Each route checks the role itself.
app.use('/', inventoryRoutes);

// Set up the database first (tables, new columns, and sample products), then start the server
initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server running at http://localhost:${PORT}`);
    });
    // Marks orders delivered and trips finished once their robot's planned time has
    // passed, so it happens even when nobody has a page open
    finishDueDeliveries();
    setInterval(finishDueDeliveries, 30 * 1000);
  })
  .catch((error) => {
    console.error('Could not set up the database. Check that MySQL is running and that .env is right.');
    console.error(error.message);
    process.exit(1);
  });