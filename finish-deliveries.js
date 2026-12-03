const pool = require('./db');
const { notifyUser } = require('./notify');

// The robots don't report back to the server, so their planned times stand in for them.
// Once a robot's time to reach a stop has passed, that order is delivered. Once its time
// to get back to the store has passed, the trip is done and the robot is free again.
// Employees can still finish a trip early, and customers can still press Got My Order.
async function finish() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    // Trips whose robot is back at the store. Trips get locked before their orders,
    // the same way the Mark as Delivered button does it, so the two never block each other.
    const [returned] = await conn.query(`
      SELECT delivery_id
      FROM Deliveries
      WHERE delivery_status = 'Out for Delivery'
        AND DATE_ADD(departure_time, INTERVAL estimated_duration MINUTE) <= NOW()
      FOR UPDATE
    `);
    const tripIds = returned.map((trip) => trip.delivery_id);
    if (tripIds.length > 0) {
      await conn.query("UPDATE Deliveries SET delivery_status = 'Completed' WHERE delivery_id IN (?)", [tripIds]);
    }

    // Orders whose stop time has passed, and anything still on a trip that just finished
    const [arrived] = await conn.query(`
      SELECT o.order_id, o.user_id
      FROM Orders AS o
      JOIN DeliveryOrders AS do ON do.order_id = o.order_id
      WHERE o.status = 'Out for Delivery'
        AND (do.estimated_arrival <= NOW() OR do.delivery_id IN (?))
      FOR UPDATE
    `, [tripIds.length > 0 ? tripIds : [0]]);
    for (const order of arrived) {
      await conn.query("UPDATE Orders SET status = 'Delivered' WHERE order_id = ?", [order.order_id]);
      await notifyUser(conn, order.user_id, `Order #${order.order_id} has been delivered by our robot!`, {
        orderId: order.order_id, link: '#/orders'
      });
    }

    await conn.commit();
    return { trips: tripIds, orders: arrived.map((order) => order.order_id) };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// The server runs this every 30 seconds, and the pages that show order statuses run it
// before they load, so a status is never behind. Only one runs at a time, and anyone who
// asks while one is running waits for that one. A problem is logged and tried again next time.
let running = null;
function finishDueDeliveries() {
  if (!running) {
    running = finish()
      .catch((err) => {
        console.error('Could not finish deliveries:', err.message);
        return null;
      })
      .finally(() => {
        running = null;
      });
  }
  return running;
}

module.exports = { finishDueDeliveries };
