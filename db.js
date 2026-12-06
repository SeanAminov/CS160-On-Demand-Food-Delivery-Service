const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
require('dotenv').config();

const config = {
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'food_delivery_db',
  port: process.env.DB_PORT || 3306,
  waitForConnections: true,
  connectionLimit: 10,
};

// Only the setup connection below runs several statements at once.
// The pool the routes use runs one at a time, which makes SQL injection harder.
const pool = mysql.createPool(config);

// schema.sql starts by making and picking food_delivery_db, so it still works when someone
// runs it by hand in MySQL Workbench. The server makes and picks the database named in
// DB_NAME itself, so it skips those lines. Otherwise the tables would always go into
// food_delivery_db, even when DB_NAME names a different database.
function schemaForConfiguredDatabase(schemaSql) {
  return schemaSql.replace(/^\s*(CREATE DATABASE|USE)\s[^;]*;[ \t\r]*$/gim, '');
}

async function initializeDatabase() {
  const schemaSql = schemaForConfiguredDatabase(fs.readFileSync(
    path.join(__dirname, 'data', 'schema.sql'),
    'utf8'
  ));

  const adminConnection = await mysql.createConnection({
    host: config.host,
    user: config.user,
    password: config.password,
    port: config.port,
    multipleStatements: true,
  });

  try {
    await adminConnection.query(`CREATE DATABASE IF NOT EXISTS \`${config.database}\``);
    await adminConnection.query(`USE \`${config.database}\``);
    await adminConnection.query(schemaSql);
    console.log(`Database initialized: ${config.database}`);
  } finally {
    await adminConnection.end();
  }
}

module.exports = pool;
module.exports.initializeDatabase = initializeDatabase;
module.exports.schemaForConfiguredDatabase = schemaForConfiguredDatabase;