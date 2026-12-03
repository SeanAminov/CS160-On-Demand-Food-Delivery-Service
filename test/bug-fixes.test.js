const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const http = require('http');
const pool = require('../db');
const { schemaForConfiguredDatabase } = require('../db');

// These tests use practice payments and the approximate map spots, so nothing here
// reaches Stripe or Google. Each test file runs by itself, so this only changes this file.
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_PUBLISHABLE_KEY;
delete process.env.GOOGLE_MAPS_API_KEY;
delete process.env.GOOGLE_MAPS_BROWSER_KEY;

const { hashPassword, loginVerification, roleVerification } = require('../auth');
const { checkAddress, addressMismatch } = require('../address');
const { finishDueDeliveries } = require('../finish-deliveries');
const userRoutes = require('../routes/users');
const cartRoutes = require('../routes/cart');
const accountRoutes = require('../routes/accounts');
const orderRoutes = require('../routes/orders');
const deliveryRoutes = require('../routes/deliveries');
const employeeRoutes = require('../routes/employee');

describe('Fixes for the bugs the other team found', () => {
  let server;
  let baseUrl;

  const stamp = Date.now();
  const password = 'bug_fix_test_password_1';
  // Everything this file makes, so it all gets cleaned up at the end
  const userIds = [];
  const tripIds = [];
  // How many of the test product checkout took out of stock, to put back at the end
  let stockTaken = 0;
  let productId;

  const call = (method, urlPath, cookie, body) =>
    fetch(`${baseUrl}${urlPath}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie && { cookie }) },
      body: body ? JSON.stringify(body) : undefined
    });

  async function makeAccount(name, role) {
    const email = `bug_fix_test_${userIds.length}_${stamp}@example.com`;
    const [result] = await pool.query(
      'INSERT INTO Users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email, await hashPassword(password), role]
    );
    userIds.push(result.insertId);
    return { id: result.insertId, email };
  }

  async function logIn(email) {
    const res = await call('POST', '/login', null, { email, password });
    assert.strictEqual(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  }

  // Saves a paid order the way checkout does, without going through checkout
  async function makeOrder(userId, status, quantity = 1) {
    const [order] = await pool.query(`
      INSERT INTO Orders (
        user_id, subtotal, total_weight, delivery_fee, tax_amount, total_price,
        delivery_address, delivery_lat, delivery_lng, status
      ) VALUES (?, 4.49, 1.00, 0.00, 0.42, 4.91, '200 E Santa Clara St, San Jose, CA 95113', 37.337000, -121.885000, ?)
    `, [userId, status]);
    await pool.query(
      'INSERT INTO OrderItems (order_id, product_id, quantity, unit_price, unit_weight) VALUES (?, ?, ?, 4.49, 1.00)',
      [order.insertId, productId, quantity]
    );
    return order.insertId;
  }

  async function statusOf(orderId) {
    const [rows] = await pool.query('SELECT status FROM Orders WHERE order_id = ?', [orderId]);
    return rows[0].status;
  }

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(session({ secret: 'bug-fix-test-secret', resave: false, saveUninitialized: false }));
    app.use('/', userRoutes);
    app.use('/', cartRoutes);
    app.use('/', accountRoutes);
    app.use('/', orderRoutes);
    app.use('/', deliveryRoutes);
    app.use('/employee', loginVerification, roleVerification('employee', 'manager'), employeeRoutes);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const [products] = await pool.query(`
      SELECT p.product_id
      FROM Products AS p
      JOIN Inventory AS i ON p.product_id = i.product_id
      WHERE p.active = TRUE AND i.quantity >= 5
      LIMIT 1
    `);
    productId = products[0].product_id;
  });

  after(async () => {
    if (stockTaken > 0) {
      await pool.query('UPDATE Inventory SET quantity = quantity + ? WHERE product_id = ?', [stockTaken, productId]);
    }
    if (tripIds.length > 0) {
      await pool.query('DELETE FROM Deliveries WHERE delivery_id IN (?)', [tripIds]);
    }
    if (userIds.length > 0) {
      const [orders] = await pool.query('SELECT order_id FROM Orders WHERE user_id IN (?)', [userIds]);
      const orderIds = orders.map((order) => order.order_id);
      if (orderIds.length > 0) {
        // Employees get notified about new orders too, so those go by order number
        await pool.query('DELETE FROM Notifications WHERE order_id IN (?)', [orderIds]);
        await pool.query('DELETE FROM Transactions WHERE order_id IN (?)', [orderIds]);
        await pool.query('DELETE FROM Orders WHERE order_id IN (?)', [orderIds]);
      }
      await pool.query('DELETE FROM Users WHERE user_id IN (?)', [userIds]);
    }
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  });

  describe('A different DB_NAME', () => {
    test('The lines that pick food_delivery_db are skipped, so DB_NAME decides where the tables go', () => {
      const sql = 'CREATE DATABASE IF NOT EXISTS food_delivery_db;\nUSE food_delivery_db;\n\nCREATE TABLE IF NOT EXISTS Users (id INT);\n';
      const result = schemaForConfiguredDatabase(sql);
      assert.ok(!/CREATE DATABASE/i.test(result));
      assert.ok(!/^\s*USE\s/im.test(result));
      assert.ok(result.includes('CREATE TABLE IF NOT EXISTS Users'));
    });

    test('Nothing left in the real schema.sql picks a database', () => {
      const schema = fs.readFileSync(path.join(__dirname, '..', 'data', 'schema.sql'), 'utf8');
      assert.ok(!schemaForConfiguredDatabase(schema).includes('food_delivery_db'));
    });
  });

  describe('Checking the street and ZIP code', () => {
    const sanJose = (street, zip) => ({ street, city: 'San Jose', state: 'CA', zip });

    test('A house number that starts with 0 is turned down', async () => {
      const result = await checkAddress(sanJose('0923 Washington Square', '95192'));
      assert.strictEqual(result.status, 400);
      assert.match(result.error, /start with 0/);
    });

    test('A street without a house number is turned down', async () => {
      const result = await checkAddress(sanJose('Washington Square', '95192'));
      assert.strictEqual(result.status, 400);
      assert.match(result.error, /house number/);
    });

    test('A good address still works without a Google key', async () => {
      const result = await checkAddress(sanJose('1 Washington Square', '95192'));
      assert.strictEqual(result.error, undefined);
      assert.strictEqual(result.address, '1 Washington Square, San Jose, CA 95192');
    });

    // The rest use what Google really sent back for these addresses
    test('When Google finds a different street, the address is turned down', () => {
      const error = addressMismatch(
        { street: '923 Washington Square', zip: '95192' },
        { number: '923', street: 'Washington Street', city: 'San Jose', zip: '95112' }
      );
      assert.match(error, /closest match is 923 Washington Street/);
    });

    test('A ZIP code that does not match the street is turned down', () => {
      const error = addressMismatch(
        { street: '1 Washington Square', zip: '95110' },
        { number: '1', street: 'Washington Square', city: 'San Jose', zip: '95192' }
      );
      assert.match(error, /ZIP code 95192, not 95110/);
    });

    test('SJSU addresses with 95192 still work, even though Google says 95112', () => {
      const error = addressMismatch(
        { street: '1 Washington Square', zip: '95192' },
        { number: '1', street: 'Washington Square', city: 'San Jose', zip: '95112' }
      );
      assert.strictEqual(error, null);
    });

    test('A made up street that Google can only place by its ZIP code is turned down', () => {
      const error = addressMismatch(
        { street: '123 Fake Street', zip: '95112' },
        { number: null, street: null, city: 'San Jose', zip: '95112' }
      );
      assert.match(error, /couldn't find that street address/);
    });

    test('Short and long street names, and leaving off the direction, still match', () => {
      assert.strictEqual(addressMismatch(
        { street: '200 Santa Clara Street', zip: '95113' },
        { number: '200', street: 'East Santa Clara Street', city: 'San Jose', zip: '95113' }
      ), null);
      assert.strictEqual(addressMismatch(
        { street: '150 E. San Fernando St', zip: '95112' },
        { number: '150', street: 'East San Fernando Street', city: 'San Jose', zip: '95112' }
      ), null);
    });

    test('A different direction or house number is turned down', () => {
      assert.match(addressMismatch(
        { street: '200 W Santa Clara St', zip: '95113' },
        { number: '200', street: 'East Santa Clara Street', city: 'San Jose', zip: '95113' }
      ), /closest match/);
      assert.match(addressMismatch(
        { street: '201 E Santa Clara St', zip: '95113' },
        { number: '200', street: 'East Santa Clara Street', city: 'San Jose', zip: '95113' }
      ), /closest match/);
    });
  });

  describe('Adding to the cart twice at the same time', () => {
    test('Both adds count, like a double click on Add to cart, even for a brand new cart', async () => {
      const customer = await makeAccount('Double Click', 'customer');
      const cookie = await logIn(customer.email);

      const responses = await Promise.all([
        call('POST', '/cart/items', cookie, { productId, quantity: 1 }),
        call('POST', '/cart/items', cookie, { productId, quantity: 1 })
      ]);
      assert.deepStrictEqual(responses.map((res) => res.status), [200, 200]);

      const cart = await (await call('GET', '/cart', cookie)).json();
      assert.strictEqual(cart.items.length, 1);
      assert.strictEqual(cart.items[0].quantity, 2);
    });
  });

  describe('Checkout sent twice at the same time', () => {
    test('Only one order is made and the customer pays once', async () => {
      const customer = await makeAccount('Double Checkout', 'customer');
      const cookie = await logIn(customer.email);

      const [[before]] = await pool.query('SELECT quantity FROM Inventory WHERE product_id = ?', [productId]);
      const [cart] = await pool.query('INSERT INTO Carts (user_id) VALUES (?)', [customer.id]);
      await pool.query('INSERT INTO CartItems (cart_id, product_id, quantity) VALUES (?, ?, 1)', [cart.insertId, productId]);

      const body = {
        delivery_address: { street: '200 E Santa Clara St', city: 'San Jose', state: 'CA', zip: '95113' },
        practice_result: 'approved'
      };
      const responses = await Promise.all([
        call('POST', '/checkout', cookie, body),
        call('POST', '/checkout', cookie, body)
      ]);
      stockTaken += 1;

      const statuses = responses.map((res) => res.status).sort();
      assert.deepStrictEqual(statuses, [201, 400]);
      const refused = await responses.find((res) => res.status === 400).json();
      assert.match(refused.error, /cart is empty/);

      const [orders] = await pool.query('SELECT order_id FROM Orders WHERE user_id = ?', [customer.id]);
      assert.strictEqual(orders.length, 1);
      const [payments] = await pool.query(
        "SELECT COUNT(*) AS count FROM Transactions WHERE order_id = ? AND payment_status = 'succeeded'",
        [orders[0].order_id]
      );
      assert.strictEqual(payments[0].count, 1);
      const [[after]] = await pool.query('SELECT quantity FROM Inventory WHERE product_id = ?', [productId]);
      assert.strictEqual(after.quantity, before.quantity - 1);
    });
  });

  describe('Packing progress is saved', () => {
    let employeeCookie;
    let customerCookie;
    let orderId;

    before(async () => {
      const employee = await makeAccount('Test Packer', 'employee');
      employeeCookie = await logIn(employee.email);
      const customer = await makeAccount('Packing Customer', 'customer');
      customerCookie = await logIn(customer.email);
      orderId = await makeOrder(customer.id, 'Pending', 2);
    });

    test('Packing the first item saves it and moves the order to Preparing', async () => {
      const res = await call('POST', `/employee/orders/${orderId}/pack`, employeeCookie, { product_id: productId });
      assert.strictEqual(res.status, 200);
      const data = await res.json();
      assert.strictEqual(data.status, 'Preparing');
      assert.deepStrictEqual(data.packed, [{ product_id: productId, packed_quantity: 1 }]);
      assert.strictEqual(await statusOf(orderId), 'Preparing');

      // The customer sees it on My Orders too
      const myOrders = await (await call('GET', '/orders', customerCookie)).json();
      assert.strictEqual(myOrders.find((order) => order.order_id === orderId).status, 'Preparing');
    });

    test('Coming back to the order shows what was already packed', async () => {
      const order = await (await call('GET', `/orders/${orderId}`, employeeCookie)).json();
      assert.strictEqual(order.items[0].packed_quantity, 1);
    });

    test('An item can not be packed more times than it was ordered', async () => {
      const second = await call('POST', `/employee/orders/${orderId}/pack`, employeeCookie, { product_id: productId });
      assert.strictEqual(second.status, 200);
      const third = await call('POST', `/employee/orders/${orderId}/pack`, employeeCookie, { product_id: productId });
      assert.strictEqual(third.status, 409);
      assert.match((await third.json()).error, /already fully confirmed/);
    });

    test('A Product ID that is not in the order is refused', async () => {
      const res = await call('POST', `/employee/orders/${orderId}/pack`, employeeCookie, { product_id: 999999999 });
      assert.strictEqual(res.status, 400);
    });

    test('An order that is already staged can not be packed', async () => {
      await pool.query("UPDATE Orders SET status = 'Staged' WHERE order_id = ?", [orderId]);
      const res = await call('POST', `/employee/orders/${orderId}/pack`, employeeCookie, { product_id: productId });
      assert.strictEqual(res.status, 409);
    });

    test('Customers can not pack orders', async () => {
      const res = await call('POST', `/employee/orders/${orderId}/pack`, customerCookie, { product_id: productId });
      assert.strictEqual(res.status, 403);
    });
  });

  describe('My Orders for employees', () => {
    test('An employee sees only their own orders on My Orders, and every order on the staff pages', async () => {
      const employee = await makeAccount('Shopping Employee', 'employee');
      const cookie = await logIn(employee.email);
      const customer = await makeAccount('Other Customer', 'customer');
      const ownOrder = await makeOrder(employee.id, 'Pending');
      const customerOrder = await makeOrder(customer.id, 'Pending');

      const mine = await (await call('GET', '/orders?mine=1', cookie)).json();
      assert.ok(mine.length > 0);
      assert.ok(mine.every((order) => order.user_id === employee.id));
      assert.ok(mine.some((order) => order.order_id === ownOrder));

      const everyOrder = await (await call('GET', '/orders', cookie)).json();
      assert.ok(everyOrder.some((order) => order.order_id === customerOrder));
    });
  });

  describe('Deliveries finish on their own', () => {
    let customer;
    let delivered;
    let laterStop;
    let finishedTrip;
    let tripStillOut;

    async function makeTrip(robot, minutesAgo, durationMinutes) {
      const [trip] = await pool.query(`
        INSERT INTO Deliveries (delivery_status, robot, total_weight, order_count, estimated_duration, departure_time)
        VALUES ('Out for Delivery', ?, 1.00, 1, ?, NOW() - INTERVAL ? MINUTE)
      `, [robot, durationMinutes, minutesAgo]);
      tripIds.push(trip.insertId);
      return trip.insertId;
    }

    async function addStop(tripId, orderId, stop, minutesFromNow) {
      await pool.query(`
        INSERT INTO DeliveryOrders (delivery_id, order_id, stop_sequence, estimated_arrival)
        VALUES (?, ?, ?, NOW() + INTERVAL ? MINUTE)
      `, [tripId, orderId, stop, minutesFromNow]);
    }

    test('Orders are delivered once the robot reaches them, and a trip finishes once its robot is back', async () => {
      customer = await makeAccount('Waiting Customer', 'customer');
      const backAtStore = await makeOrder(customer.id, 'Out for Delivery');
      delivered = await makeOrder(customer.id, 'Out for Delivery');
      laterStop = await makeOrder(customer.id, 'Out for Delivery');

      // This robot left 20 minutes ago on a 10 minute trip, so it's back
      finishedTrip = await makeTrip('Test Robot A', 20, 10);
      await addStop(finishedTrip, backAtStore, 1, -15);
      // This one left just now on an hour long trip. It reached its first stop a minute ago.
      tripStillOut = await makeTrip('Test Robot B', 0, 60);
      await addStop(tripStillOut, delivered, 1, -1);
      await addStop(tripStillOut, laterStop, 2, 30);

      await finishDueDeliveries();

      assert.strictEqual(await statusOf(backAtStore), 'Delivered');
      assert.strictEqual(await statusOf(delivered), 'Delivered');
      assert.strictEqual(await statusOf(laterStop), 'Out for Delivery');

      const [trips] = await pool.query('SELECT delivery_id, delivery_status FROM Deliveries WHERE delivery_id IN (?) ORDER BY delivery_id', [[finishedTrip, tripStillOut]]);
      assert.deepStrictEqual(trips.map((trip) => trip.delivery_status), ['Completed', 'Out for Delivery']);

      const [notes] = await pool.query('SELECT message FROM Notifications WHERE user_id = ?', [customer.id]);
      assert.ok(notes.some((note) => note.message === `Order #${delivered} has been delivered by our robot!`));
    });

    test('The Accounts page counts only the order still on the way, and the account can be deleted once it arrives', async () => {
      const manager = await makeAccount('Test Manager', 'manager');
      const cookie = await logIn(manager.email);

      const accounts = await (await call('GET', '/users', cookie)).json();
      assert.strictEqual(accounts.find((account) => account.user_id === customer.id).orders_on_the_way, 1);

      const blocked = await call('DELETE', `/users/${customer.id}`, cookie);
      assert.strictEqual(blocked.status, 409);

      // The robot reaches the last stop and gets back to the store
      await pool.query('UPDATE DeliveryOrders SET estimated_arrival = NOW() - INTERVAL 1 MINUTE WHERE order_id = ?', [laterStop]);
      await pool.query('UPDATE Deliveries SET departure_time = NOW() - INTERVAL 2 HOUR WHERE delivery_id = ?', [tripStillOut]);

      const deleted = await call('DELETE', `/users/${customer.id}`, cookie);
      assert.strictEqual(deleted.status, 200);
      assert.strictEqual(await statusOf(laterStop), 'Delivered');
    });
  });
});
