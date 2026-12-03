const express = require('express');
const pool = require('../db');
const { notifyUser, statusMessage } = require('../notify');
const router = express.Router();

// server.js only lets employees and managers reach these routes

// Orders that have been paid for and still need to be packed or sent out
router.get('/orders', async (req, res) => {
  try {
    const [orders] = await pool.query(`
      SELECT o.order_id, u.name AS customer, o.total_weight, o.status, o.created_at
      FROM Orders AS o
      JOIN Users AS u ON o.user_id = u.user_id
      WHERE o.status IN ('Pending', 'Preparing', 'Staged')
      ORDER BY o.created_at
    `);
    res.json(orders);
  } catch (error) {
    console.error('Employee Orders Error: ', error);
    res.status(500).json({ error: 'Could not load orders.' });
  }
});

// POST /employee/orders/:id/pack
// The packing page sends each Product ID the employee confirms. The counts are saved
// here, so leaving the page and coming back doesn't lose them. Packing the first item
// moves the order from Pending to Preparing, which the customer sees on My Orders.
router.post('/orders/:id/pack', async (req, res) => {
  const orderId = Number(req.params.id);
  const productId = Number((req.body || {}).product_id);
  if (!Number.isInteger(productId)) {
    return res.status(400).json({ error: 'Please enter a Product ID.' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Locking the order keeps two employees packing it at once from counting past the quantity
    const [orders] = await conn.query('SELECT status, user_id FROM Orders WHERE order_id = ? FOR UPDATE', [orderId]);
    if (orders.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Order not found.' });
    }
    const { status, user_id: customerId } = orders[0];
    if (status !== 'Pending' && status !== 'Preparing') {
      await conn.rollback();
      return res.status(409).json({ error: `This order is already ${status}, so there is nothing left to pack.` });
    }

    const [items] = await conn.query(
      'SELECT order_item_id, quantity, packed_quantity FROM OrderItems WHERE order_id = ? AND product_id = ?',
      [orderId, productId]
    );
    if (items.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'That Product ID is not part of this order.' });
    }
    if (items[0].packed_quantity >= items[0].quantity) {
      await conn.rollback();
      return res.status(409).json({ error: 'This item is already fully confirmed.' });
    }

    await conn.query('UPDATE OrderItems SET packed_quantity = packed_quantity + 1 WHERE order_item_id = ?', [items[0].order_item_id]);
    if (status === 'Pending') {
      await conn.query("UPDATE Orders SET status = 'Preparing' WHERE order_id = ?", [orderId]);
      await notifyUser(conn, customerId, statusMessage(orderId, 'Preparing'), { orderId, link: '#/orders' });
    }

    const [packed] = await conn.query('SELECT product_id, packed_quantity FROM OrderItems WHERE order_id = ?', [orderId]);
    await conn.commit();
    res.json({ order_id: orderId, status: 'Preparing', packed });
  } catch (error) {
    await conn.rollback();
    console.error('Packing Error: ', error);
    res.status(500).json({ error: 'Could not save that item. Please try again.' });
  } finally {
    conn.release();
  }
});

module.exports = router;
