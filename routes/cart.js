const express = require('express');
const pool = require('../db');
const router = express.Router();

const FREE_DELIVERY_LIMIT = 20;
const DELIVERY_FEE = 10;
// One robot carries up to 200 lbs, so a cart can't weigh more than that
const MAX_CART_WEIGHT = 200;
const TAX_RATE = process.env.TAX_RATE ? Number(process.env.TAX_RATE) : 0.09375;

// The logged in user comes from the session, not from anything the browser sends
function getUserId(req) {
  return req.session.user ? req.session.user.user_id : null;
}

// Finds the user's cart, making one if they don't have it yet.
// Sends a 401 and returns null if nobody valid is logged in.
async function getCartId(req, res) {
  const userId = getUserId(req);
  if (userId) {
    const [users] = await pool.query('SELECT user_id FROM Users WHERE user_id = ?', [userId]);
    if (users.length > 0) {
      const [rows] = await pool.query('SELECT cart_id FROM Carts WHERE user_id = ?', [userId]);
      if (rows.length > 0) {
        return rows[0].cart_id;
      }
      // Two requests at once can both find no cart. IGNORE lets the second one skip making
      // a duplicate, and then both read the cart that was made.
      await pool.query('INSERT IGNORE INTO Carts (user_id) VALUES (?)', [userId]);
      const [made] = await pool.query('SELECT cart_id FROM Carts WHERE user_id = ?', [userId]);
      return made[0].cart_id;
    }
  }
  res.status(401).json({ error: 'Please log in to use your cart.' });
  return null;
}

// Price and weight always come from the database, not from the browser
async function buildCart(cartId) {
  const [items] = await pool.query(`
    SELECT ci.cart_item_id, ci.product_id, ci.quantity,
           p.name, p.price, p.weight, i.quantity AS stock
    FROM CartItems AS ci
    JOIN Products AS p ON ci.product_id = p.product_id
    JOIN Inventory AS i ON p.product_id = i.product_id
    WHERE ci.cart_id = ?
    ORDER BY ci.cart_item_id
  `, [cartId]);

  let subtotal = 0;
  let totalWeight = 0;
  for (const item of items) {
    item.price = Number(item.price);
    item.weight = Number(item.weight);
    subtotal += item.price * item.quantity;
    totalWeight += item.weight * item.quantity;
  }

  let deliveryFee = 0;
  if (items.length > 0 && totalWeight >= FREE_DELIVERY_LIMIT) {
    deliveryFee = DELIVERY_FEE;
  }

  // Flat sales tax applied to product subtotal only, per Part 2 spec
  const taxAmount = Number((subtotal * TAX_RATE).toFixed(2));
  const total = Number((subtotal + deliveryFee + taxAmount).toFixed(2));

  return {
    items,
    subtotal: Number(subtotal.toFixed(2)),
    totalWeight: Number(totalWeight.toFixed(2)),
    maxWeight: MAX_CART_WEIGHT,
    deliveryFee,
    taxRate: TAX_RATE,
    taxAmount,
    total,
  };
}

async function getStock(productId) {
  const [rows] = await pool.query(`
    SELECT i.quantity
    FROM Products AS p
    JOIN Inventory AS i ON p.product_id = i.product_id
    WHERE p.product_id = ? AND p.active = TRUE
  `, [productId]);
  return rows.length > 0 ? rows[0].quantity : null;
}

// Gives back a warning if changing this product to newQuantity would make the cart
// heavier than a robot can carry. Gives back null if it fits.
async function checkWeight(cartId, productId, newQuantity) {
  const [others] = await pool.query(`
    SELECT COALESCE(SUM(p.weight * ci.quantity), 0) AS weight
    FROM CartItems AS ci
    JOIN Products AS p ON ci.product_id = p.product_id
    WHERE ci.cart_id = ? AND ci.product_id <> ?
  `, [cartId, productId]);
  const [products] = await pool.query('SELECT weight FROM Products WHERE product_id = ?', [productId]);

  const newWeight = Number((Number(others[0].weight) + Number(products[0].weight) * newQuantity).toFixed(2));
  if (newWeight > MAX_CART_WEIGHT) {
    return `Your cart can't go over ${MAX_CART_WEIGHT} lb, since that's all one robot can carry. This would make it ${newWeight.toFixed(2)} lb.`;
  }
  return null;
}

function isValidQuantity(quantity) {
  return Number.isInteger(quantity) && quantity > 0;
}

router.get('/cart', async (req, res) => {
  try {
    const cartId = await getCartId(req, res);
    if (!cartId) return;
    res.json(await buildCart(cartId));
  } catch (error) {
    console.error('Cart Error: ', error);
    res.status(500).json({ error: 'Could not load the cart.' });
  }
});

router.post('/cart/items', async (req, res) => {
  const productId = Number(req.body.productId);
  const quantity = Number(req.body.quantity ?? 1);
  if (!Number.isInteger(productId) || !isValidQuantity(quantity)) {
    return res.status(400).json({ error: 'Invalid product or quantity.' });
  }
  const conn = await pool.getConnection();
  try {
    const stock = await getStock(productId);
    if (stock === null) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    const cartId = await getCartId(req, res);
    if (!cartId) return;

    // Lock the cart while adding, so two adds at once, like a double click, take turns.
    // Otherwise both could find the item missing and both try to put it in the cart.
    await conn.beginTransaction();
    await conn.query('SELECT cart_id FROM Carts WHERE cart_id = ? FOR UPDATE', [cartId]);
    const [existing] = await conn.query(
      'SELECT quantity FROM CartItems WHERE cart_id = ? AND product_id = ?', [cartId, productId]
    );
    const newQuantity = (existing.length > 0 ? existing[0].quantity : 0) + quantity;
    if (newQuantity > stock) {
      await conn.rollback();
      return res.status(409).json({ error: `Only ${stock} left in stock.` });
    }
    const tooHeavy = await checkWeight(cartId, productId, newQuantity);
    if (tooHeavy) {
      await conn.rollback();
      return res.status(409).json({ error: tooHeavy });
    }
    if (existing.length > 0) {
      await conn.query(
        'UPDATE CartItems SET quantity = ? WHERE cart_id = ? AND product_id = ?', [newQuantity, cartId, productId]
      );
    } else {
      await conn.query(
        'INSERT INTO CartItems (cart_id, product_id, quantity) VALUES (?, ?, ?)', [cartId, productId, quantity]
      );
    }
    await conn.commit();
    res.json(await buildCart(cartId));
  } catch (error) {
    await conn.rollback();
    console.error('Cart Error: ', error);
    res.status(500).json({ error: 'Could not add the item.' });
  } finally {
    conn.release();
  }
});

router.put('/cart/items/:id', async (req, res) => {
  const quantity = Number(req.body.quantity);
  if (!isValidQuantity(quantity)) {
    return res.status(400).json({ error: 'Quantity must be at least 1.' });
  }
  try {
    const cartId = await getCartId(req, res);
    if (!cartId) return;
    const [rows] = await pool.query(
      'SELECT product_id, quantity FROM CartItems WHERE cart_item_id = ? AND cart_id = ?', [req.params.id, cartId]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Item not found in your cart.' });
    }
    const stock = await getStock(rows[0].product_id);
    if (stock === null || quantity > stock) {
      return res.status(409).json({ error: `Only ${stock ?? 0} left in stock.` });
    }
    // Taking some out is always fine, even if the cart is still too heavy
    if (quantity > rows[0].quantity) {
      const tooHeavy = await checkWeight(cartId, rows[0].product_id, quantity);
      if (tooHeavy) {
        return res.status(409).json({ error: tooHeavy });
      }
    }
    await pool.query('UPDATE CartItems SET quantity = ? WHERE cart_item_id = ?', [quantity, req.params.id]);
    res.json(await buildCart(cartId));
  } catch (error) {
    console.error('Cart Error: ', error);
    res.status(500).json({ error: 'Could not update the item.' });
  }
});

router.delete('/cart/items/:id', async (req, res) => {
  try {
    const cartId = await getCartId(req, res);
    if (!cartId) return;
    const [result] = await pool.query(
      'DELETE FROM CartItems WHERE cart_item_id = ? AND cart_id = ?', [req.params.id, cartId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Item not found in your cart.' });
    }
    res.json(await buildCart(cartId));
  } catch (error) {
    console.error('Cart Error: ', error);
    res.status(500).json({ error: 'Could not remove the item.' });
  }
});

router.buildCart = buildCart;
router.getCartId = getCartId;
router.TAX_RATE = TAX_RATE;

module.exports = router;

