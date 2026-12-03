# OFS Organic Food Delivery

CS 160 Section 4, Team 1

A website where customers in downtown San Jose can order organic groceries and get them delivered by our delivery robot.

What we're using:

* Frontend: HTML, CSS, and JavaScript
* Backend: Node.js with Express
* Database: MySQL
* Logins: sessions with express-session, and passwords hashed with bcrypt
* Payments: Stripe test mode
* Maps and routing: Google Maps Platform (Geocoding API, Routes API driving routes with traffic, and the Maps JavaScript API for the map)

How-to video (installing, setting up, and using the site without any keys): https://youtu.be/l5feufN-W3I

## Run it with Docker (easiest)

This is the quickest way to try the whole site. Docker runs the website and its own MySQL database together, so you don't need to install Node.js or MySQL.

1. Install Docker Desktop from https://www.docker.com/products/docker-desktop/ and open it. It works on Windows and Mac, including Apple Silicon Macs. On Windows, the installer may set up WSL 2 and ask you to restart. Signing in to Docker is optional. Wait until it says Docker is running.
2. Get the code. Either press the green Code button at the top of this page, choose Download ZIP, and unzip it, or clone it with Git (see step 3 below).
3. Open a terminal in the folder that has `docker-compose.yml` in it (see step 4 below). If you unzipped the download on Windows, that's the inner folder with the same name.
4. Run:

        docker compose up --build

5. When the terminal says `Server running`, open http://localhost:3000. The first start takes a few minutes while Docker downloads Node.js and MySQL.

The first time the server starts, it makes the database, the tables, the sample products, and the test accounts, and they stay there between runs. The test accounts are listed under Test accounts below.

* Stop the site: press Ctrl+C in that terminal, or run `docker compose down`.
* Start it again later: `docker compose up`. Your orders and accounts are still there.
* Start over with a fresh database: `docker compose down -v`, then `docker compose up`.
* If something else is using port 3000, pick another port, like `OFS_PORT=3100 docker compose up` on Mac, or `$env:OFS_PORT=3100; docker compose up` in Windows PowerShell, then open http://localhost:3100.

The site works without any keys. Checkout uses practice payments, where you pick whether the payment goes through or gets declined, and robot routes come from OpenStreetMap without traffic. For the full features, Stripe test mode checkout and Google driving routes with live traffic, add your keys. Make a `.env` file next to `docker-compose.yml` (run `notepad .env` on Windows or `nano .env` on a Mac) with these lines, then run `docker compose up` again:

    STRIPE_PUBLISHABLE_KEY=pk_test_your_key
    STRIPE_SECRET_KEY=sk_test_your_key
    GOOGLE_MAPS_API_KEY=your_google_key

Stripe's test keys are in the Stripe dashboard under Developers, then API keys. A Google Maps key needs the Geocoding API, Routes API, and Maps JavaScript API turned on (see How to get a Google Maps API key below). The keys stay on your computer. They're never copied into the Docker image.

The same `.env` file can also change the sales tax rate with a line like `TAX_RATE=0.0925`. It's 0.09375 (9.375 percent, San Jose's rate) if you leave it out.

## How to run it without Docker

The commands are the same on Windows and Mac. The only differences are how you install things and how you open a terminal in the project folder.

### 1. Install Node.js

You need Node.js 20 or newer. To check what you have, run `node -v` in a terminal.

* Windows: download the LTS installer from https://nodejs.org and run it.
* Mac: download the LTS installer from https://nodejs.org, or if you use Homebrew, run `brew install node`.

### 2. Install MySQL

You need MySQL Server, and MySQL Workbench makes it easier to look at the data.

* Windows: download the MySQL Installer from https://dev.mysql.com/downloads/installer/ and install MySQL Server and MySQL Workbench.
* Mac: download MySQL Community Server and MySQL Workbench from https://dev.mysql.com/downloads/, or if you use Homebrew, run `brew install mysql`.

When it asks you to set a root password, write it down. You'll need it in step 6.

### 3. Get the code

Clone the repo with GitHub Desktop, or run this in a terminal:

    git clone https://github.com/SeanAminov/CS160-On-Demand-Food-Delivery-Service.git

### 4. Open a terminal in the project folder

* VS Code (Windows or Mac): open the project folder, then go to Terminal > New Terminal. It opens in the right folder.
* Windows without VS Code: open the folder in File Explorer, right click an empty spot, and choose Open in Terminal.
* Mac without VS Code: open the Terminal app, type `cd ` with a space after it, drag the project folder into the window, and press Return.

### 5. The database

You don't have to run anything for this. Every time the server starts, it runs `data/schema.sql`, which makes the database named in `DB_NAME` (`food_delivery_db` unless you change it), the tables, and the sample products if they're missing, and adds any new columns that have an "add if missing" step (see Changing the database below). It never deletes anything or makes duplicate products.

MySQL just has to be running, and your MySQL password has to be in `.env` (next step). You can still open `data/schema.sql` in MySQL Workbench and run it yourself, and Workbench is handy for looking at the data.

### 6. Make your .env file

Make a file named `.env` in the main project folder (next to `server.js`) with this in it:

    DB_HOST=localhost
    DB_USER=root
    DB_PASSWORD=your MySQL root password
    DB_NAME=food_delivery_db
    DB_PORT=3306
    SESSION_SECRET=any long random text you make up
    STRIPE_PUBLISHABLE_KEY=the team's pk_test_ key
    STRIPE_SECRET_KEY=the team's sk_test_ key
    GOOGLE_MAPS_API_KEY=your Google Maps API key (optional for local dev)

Git ignores `.env`, so it never gets uploaded. Everyone makes their own. The database password and session secret don't need to match anyone else's, but the Stripe keys are the same for everyone.

**The Stripe keys:** the team shares one Stripe account in test mode, so no real money ever moves. Ask Sean for the keys in a private message. Never put them in the code, on GitHub, or in a public channel. The publishable key (`pk_test_`) is fine for browsers to see, but the secret key (`sk_test_`) can make charges and refunds, so it has to stay private. Without the keys the site still runs, and checkout uses a practice payment instead, where you pick whether it goes through or gets declined. Nothing is charged either way, so anyone can try the whole site without a Stripe account.

**The Google Maps key:** used to find where each delivery address really is (and turn down a street or ZIP code that doesn't match a real address), plan each robot trip as a driving route with the best stop order, and show the Google map. The robot is a self-driving vehicle, so its route uses the traffic at the moment it leaves, each stop's time comes from that route, and the route map shows how many minutes traffic adds. The team shares one key, so ask Sean for it in a private message, the same as the Stripe keys. Without the key, the site still runs: addresses get approximate spots near downtown (only the house number, city, and ZIP code get checked), routes come from the free OpenStreetMap road route server (which has no traffic), and the map uses OpenStreetMap.

**How to get a Google Maps API key (step by step):**

1. Go to the [Google Cloud Console](https://console.cloud.google.com/) and sign in with your Google account.
2. Click the project dropdown at the top and click **New Project** (you can name it `OFS-Food-Delivery`), then click **Create**.
3. Open the left menu (three lines at top left), go to **Billing**, and link a billing account with a card. Google won't run the APIs without one, but our usage stays inside the free monthly amount.
4. In the top search bar, search for each of these 3 APIs and click **Enable**:
   * **Geocoding API**
   * **Routes API** (Google Maps Platform's modern routing service)
   * **Maps JavaScript API**
5. Open the left menu and go to **APIs & Services > Credentials**.
6. Click **+ Create Credentials** at the top of the page and select **API key**. If Google asks you to pick a restriction type, click **Maybe later**.
7. Copy your key and paste it into your `.env` file next to `GOOGLE_MAPS_API_KEY=`.
8. (Optional but recommended) Click **Edit API key** on the screen, and under **API restrictions**, select the 3 APIs above (Geocoding API, Routes API, and Maps JavaScript API) so the key is restricted to our delivery services. Leave **Application restrictions** on **None**, because our server uses the key too and a website restriction would block it.
9. (Optional but recommended) Open each of the 3 APIs, go to its **Quotas** tab, and lower the requests per day to a few hundred so the key can never run up a bill.
10. (Recommended for a site other people use) The route maps load in the browser, so anyone logged in can see the key they're given. Make a second key just for them: create another API key, select only **Maps JavaScript API** under **API restrictions**, and under **Application restrictions** pick **Websites** and add your site, like `http://localhost:3000/*`. Put it in `.env` next to `GOOGLE_MAPS_BROWSER_KEY=`. The maps then get that key, and the main key never leaves the server. Without it, logged in users get the main key, and people who aren't logged in never get a key.

**What SESSION_SECRET is for:** when you log in, the server gives your browser a cookie with a session ID, and it signs that cookie using this secret. When the cookie comes back, the server checks the signature, so nobody can edit their cookie to pretend to be someone else. The secret has to stay private, which is why it goes in `.env` instead of the code. If it's missing, the server uses a test secret that's written in the code, which is fine on your own computer but not safe anywhere real. If you change it, everyone gets logged out.

Sessions are kept in the server's memory, so restarting the server also logs everyone out. That's normal.

### 7. Install and start

    npm install
    npm run dev

You only need `npm install` the first time, and again after pulling changes that add new packages.

Then go to http://localhost:3000

`npm run dev` restarts the server when you save a file. If you only changed something in the public folder, just refresh the page. If the page still looks old, press Ctrl and F5 (Command, Shift, and R on a Mac).

To stop the server, click in the terminal and press Control and C together. This is Control on a Mac too, not Command.

If you get an error saying port 3000 is already in use, the server is probably still running in another terminal. Stop that one first.

## Test accounts

The server makes these accounts when it starts, if they aren't there yet. They all use the password `12345678`. Anyone who registers on the site is a customer.

* `customer1@gmail.com` customer
* `customer2@gmail.com` customer
* `employee1@gmail.com` employee
* `manager1@gmail.com` manager

These are only for testing on your own computer. An account that already exists keeps its password. When the server starts, employee1 and manager1 always get their roles back, and all four are turned back on in case one was deleted while testing.

## Testing payments

Checkout uses Stripe's card box in test mode. These are Stripe's test cards. Use any expiration date in the future, like 12/34, and any 3 digit CVC, like 123:

* `4242 4242 4242 4242` goes through
* `4000 0000 0000 0002` is declined
* `4000 0000 0000 9995` is declined for insufficient funds

Cancelling a paid order refunds it through Stripe. Payments and refunds show up in the Stripe dashboard under Transactions.

When a card is declined, the order is still saved with the status Declined, along with its items, so managers can see who tried and what was in the cart on Order Management and Transaction History. Nothing is charged, the stock doesn't change, and the customer's cart stays the same so they can try another card.

Without Stripe keys, checkout shows a practice payment instead, where you pick whether it goes through or gets declined. Declines, cancels, and refunds work the same way, and nothing is charged.

## Folders

    server.js          the Express server
    Dockerfile         builds the website's Docker image
    docker-compose.yml runs the website and MySQL together with Docker
    db.js              the MySQL connection, and the setup that runs schema.sql when the server starts
    auth.js            password hashing and the login and role checks
    address.js         checks delivery addresses for checkout and My Account
    routes/            the API routes (users, accounts, cart, orders, deliveries, employee, inventory, products, transactions, notifications)
    notify.js          saves notifications for customers, employees, and managers
    finish-deliveries.js marks orders delivered and trips finished once the robot's planned time passes
    cancel-order.js    cancels and refunds an order, for managers cancelling one and for deleted accounts
    data/schema.sql    creates the database, tables, and sample products
    public/index.html  the header, nav, and footer that every page shares
    public/css/        styles
    public/js/app.js   picks which page to show based on the URL
    public/js/pages/   one file per page

`data/products.js` is from before we had the database and isn't used anymore.

## Pages

Each page is its own file in `public/js/pages`. The part of the URL after the # decides which one shows up, so `#/cart` shows `cart.js`.

* `#/` home.js
* `#/login` login.js
* `#/forgot-password` forgot-password.js, which shows the reset code on the page since the site doesn't send email
* `#/register` register.js
* `#/catalog` catalog.js
* `#/cart` cart.js
* `#/checkout` checkout.js
* `#/orders` orders.js, where customers track their deliveries and press Got My Order once their groceries arrive. It only shows your own orders, even for employees and managers, and it checks for status changes every 15 seconds
* `#/account` account.js, where customers save their delivery address and can delete their account
* `#/employee` employee.js
* `#/employee-packing` employee-packing.js, where each item an employee confirms is saved right away, so leaving the page and coming back keeps the progress
* `#/employee-shipping` employee-shipping.js, where employees pick a robot and send out a trip
* `#/manager` manager.js
* `#/employee-inventory` the same page for employees, who can check stock and change it but can't edit, add, or remove products
* `#/manager-inventory` manager-inventory.js, where managers add, edit, and remove products, change stock, and see what's running low (at or below its reorder level). Prices and weights can have at most 2 decimal places
* `#/manager-orders` manager-orders.js, where clicking an order shows the products in it
* `#/manager-transactions` manager-transactions.js, the payments and refunds from Stripe matched to our orders
* `#/manager-accounts` manager-accounts.js, where managers see every account and delete customer and employee accounts
* `#/notifications` notifications.js, the logged in user's notifications

All of these work. Only managers can cancel orders, so employees don't see the Cancel buttons.

Every trip's route map (on the Employee Dashboard, on Waiting to Ship after a robot goes out, and on My Orders) has a Trip Simulation under it. Dragging its timeline moves the robot along the planned route, and it reaches each stop at its ETA. A trip that's out right now starts where the robot would be at this moment and keeps moving in real time. The simulation only moves the robot on the page. The server marks each order delivered once the robot's time to reach it has passed, and finishes the trip once the robot is back at the store, so the robot is free again (`finish-deliveries.js`). Employees can still finish a trip early, and customers can still press Got My Order. The simulation code is in `public/js/robot-simulation.js`.

Notifications show up under Notifications in the header, with the number of unread ones next to it, and opening the page marks them read. Customers get one whenever their order changes (placed, being packed, packed, out for delivery, delivered, failed, or cancelled) and when their card is declined. Employees get one for each new order to pack and when a customer presses Got My Order. Managers get one when a product drops to its low stock level or runs out, and when a delivery fails. Each one links to the page that needs attention. The code that saves them is in `notify.js`.

Anyone can delete their own account from My Account, and managers can delete customer and employee accounts from Accounts. Deleting an account turns it off instead of erasing it, so its past orders and payments stay in the records. Orders that haven't shipped are cancelled and refunded, and an order that's out for delivery has to arrive first. Logging in with a deleted account says it's not active anymore. A manager can't delete their own account if they're the only manager.

Pages starting with `#/employee` are only for employees and managers, and `#/manager` is only for managers. `app.js` checks this before showing the page. The server also checks the role before sending any employee data, and that's the check that actually protects it.

To work on a page, open its file and change what `show()` puts on the page. `catalog.js` shows how to get data from the server.

## API

* `GET /products` the products that are for sale
* `POST /products` add a product with its starting stock (managers only)
* `PUT /products/:id` change a product's name, price, weight, category, description, photo, and low stock level (managers only)
* `DELETE /products/:id` take a product out of the shop and out of every cart. Old orders still show it (managers only)
* `POST /register`, `POST /login`, `POST /logout` accounts
* `POST /forgot-password/code`, `POST /forgot-password/reset` get a reset code and set a new password
* `GET /profile` who is logged in
* `GET /profile/address`, `PUT /profile/address` the logged in user's saved delivery address
* `DELETE /profile` delete the logged in user's own account
* `GET /users` every account, with how many of its orders haven't shipped (managers only)
* `DELETE /users/:id` delete a customer or employee account (managers only)
* `GET /cart` the logged in user's cart, with the subtotal, total weight, delivery fee, and tax
* `POST /cart/items`, `PUT /cart/items/:id`, `DELETE /cart/items/:id` add, change, and remove cart items. A cart can't go over 200 lb, since that's all one robot can carry
* `GET /stripe-key` the publishable key the checkout page needs for Stripe's card box
* `POST /checkout` charges the card through Stripe and turns the cart into an order
* `GET /orders`, `GET /orders/:id` a customer's own orders, or every order for staff. `GET /orders?mine=1` gives anyone just their own orders, which is what My Orders uses
* `PUT /orders/:id/status` move an order to its next status (employees and managers, but only managers can cancel)
* `POST /orders/:id/cancel` cancel an order, refund it, and put its items back in stock (managers only)
* `POST /orders/:id/received` a customer marks their own order delivered while it's out for delivery (customers only)
* `POST /deliveries/batches` sends a robot out with staged orders and optimized multi-stop route with traffic (employees and managers only)
* `GET /deliveries`, `GET /deliveries/:id`, `PUT /deliveries/:id/complete` robot trips
* `GET /maps-key` the Google Maps key for the route maps, only for people who are logged in. It sends `GOOGLE_MAPS_BROWSER_KEY` when there is one
* `GET /employee/orders` paid orders that need to be packed (employees and managers only)
* `POST /employee/orders/:id/pack` saves one packed item for the packing page. The first one moves the order to Preparing (employees and managers only)
* `GET /inventory` stock for every product (employees and managers)
* `PATCH /inventory/:productId` raise or lower one product's stock (employees and managers)
* `GET /transactions` payments and refunds from Stripe, matched to orders by Stripe ID (managers only)
* `GET /notifications` the 50 newest notifications for whoever is logged in
* `PUT /notifications/:id/read` mark one of your own notifications as read

The rest of the planned routes are in the API Design section of our Part 2 document.

## Status

Everything planned for Part III is done: delivery routes and Google Maps (geocoding, multi-stop round-trip driving routes with traffic and the best stop order, the interactive map, and the trip simulation), password reset, account deletion, Docker, and testing with the test plan from Part 2. Our Part III document has the backlog with who did what, the meeting minutes, and the test results.

For Part V we fixed the bugs another team found while testing our site: a different `DB_NAME` now works, streets and ZIP codes are checked against Google, checkout sent twice at once only charges once, the maps key is only for people who are logged in, cancelled orders don't show a route, orders are marked delivered once the robot reaches them, packing progress is saved, My Orders only shows your own orders and updates by itself, and the manager dashboard links to Accounts. Our own full test of the site afterward found one more: adding the same item twice at once, like a double click on Add to cart, failed one of the two, so we fixed that too. `test/bug-fixes.test.js` tests them.

## Working on the repo

Make a new branch for your task, push it, and open a pull request. Have someone on the team look it over before it gets merged into main.

## Changing the database

Every table in `data/schema.sql` uses `CREATE TABLE IF NOT EXISTS`, which only builds a table the first time. If the table is already there, MySQL skips the whole thing, including any column you just typed into it. So everyone who already has the database would never get your new column, and any code that uses it would break for them.

When you add a column:

1. Add it to the table's `CREATE TABLE` so brand new databases get it.
2. Also add an "add if missing" step right under that table so everyone else gets it. The easiest way is to copy the `address` step under the Users table and change the names. For example, a `phone` column on Users would be:

```sql
SET @phone_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'Users'
      AND COLUMN_NAME = 'phone'
);
SET @add_phone_column_sql = IF(
    @phone_column_exists = 0,
    'ALTER TABLE Users ADD COLUMN phone VARCHAR(20) NULL',
    'SELECT 1'
);
PREPARE add_phone_column_statement FROM @add_phone_column_sql;
EXECUTE add_phone_column_statement;
DEALLOCATE PREPARE add_phone_column_statement;
```

Then restart the server. The terminal should say "Database initialized", and everyone else gets the column the next time they start theirs. Nobody has to run SQL by hand.

A new table only needs `CREATE TABLE IF NOT EXISTS`. New sample rows should skip ones that already exist, so nothing gets added twice.

Sample products are different. Managers can rename products, so the first 16 only go into an empty table. Otherwise a restart would add the old name back as a new product. If you add a new sample product, give it its own `WHERE NOT EXISTS` check on the name so people who already have the database get it too.
