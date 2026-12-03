const pool = require('./db');
const { notifyUser } = require('./notify');

// The robots don't report back to the server, so their planned times stand in for them.
// Once a robot's time to reach a stop has passed, that order is delivered. Once its time
// to get back to the store has passed, the trip is done and the robot is free again.
// Employees can still finish a trip early, and customers can still press Got My Order.
async function finish() {
  // Plain reads first, so nothing gets locked while looking. A locking read here would
  // lock every row it looks through, and that can deadlock with a checkout or a robot
  // leaving at the same time.
  const [returned] = await pool.query(`
    SELECT delivery_id
    FROM Deliveries
    WHERE delivery_status = 'Out for Delivery'
      AND DATE_ADD(departure_time, INTERVAL estimated_duration MINUTE) <= NOW()
  `);
  const tripIds = returned.map((trip) => trip.delivery_id);

  // Orders whose stop time has passed, and anything still on a trip whose robot is back
  const [arrived] = await pool.query(`
    SELECT o.order_id, o.user_id
    FROM Orders AS o
    JOIN DeliveryOrders AS do ON do.order_id = o.order_id
    WHERE o.status = 'Out for Delivery'
      AND (do.estimated_arrival <= NOW() OR do.delivery_id IN (?))
  `, [tripIds.length > 0 ? tripIds : [0]]);

  // Each order is saved on its own, and the update checks the status again, so an order
  // someone else just changed is skipped. Only the update that really changed it sends
  // the notification, so the customer never gets it twice.
  const delivered = [];
  for (const order of arrived) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const [result] = await conn.query(
        "UPDATE Orders SET status = 'Delivered' WHERE order_id = ? AND status = 'Out for Delivery'",
        [order.order_id]
      );
      if (result.affectedRows === 1) {
        await notifyUser(conn, order.user_id, `Order #${order.order_id} has been delivered by our robot!`, {
          orderId: order.order_id, link: '#/orders'
        });
        delivered.push(order.order_id);
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  // The trips finish last, once their orders are delivered
  for (const tripId of tripIds) {
    await pool.query(
      "UPDATE Deliveries SET delivery_status = 'Completed' WHERE delivery_id = ? AND delivery_status = 'Out for Delivery'",
      [tripId]
    );
  }

  return { trips: tripIds, orders: delivered };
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
