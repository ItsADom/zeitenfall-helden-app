// Every schema of helden.db, in boot order. One import for the server (index.ts)
// and for the tests, so both open the database the same way.
import './db.js';
// After db.js: the wiki schema uses the same `db` and may only run once the base
// tables and their migrations are through.
import './wiki/schema.js';
// World map: same reason, same place (after db.js).
import './weltkarte/schema.js';
// Calendar: after the map schema (diary entries link to map places).
import './kalender/schema.js';
