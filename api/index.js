/* Serverless entry point.

   The same application that runs behind `npm start` runs here — this file
   only bridges the platform's invocation to the request handler and makes
   sure the database is up before the first request is served.

   A serverless filesystem is read-only apart from /tmp and is not shared
   between instances, so SQLite cannot back a deployment: sessions written by
   one instance would be invisible to the next. PostgreSQL is therefore
   required, and if it is not configured we say so plainly with 503 rather
   than fail in a way that looks like a bug. The interface treats an
   unavailable API as "not connected" and runs from the bundled dataset, so
   the demonstration still works — it simply is not the live one. */
'use strict';

const configured = !!(
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_URL_NON_POOLING ||
  (process.env.PGHOST && process.env.PGUSER)
);

if (configured) process.env.DB_DRIVER = 'postgres';

let app = null;
if (configured) app = require('../server/server.js');

module.exports = async function (req, res) {
  if (!configured) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({
      error: 'no database configured for this deployment',
      detail: 'Set DATABASE_URL to a PostgreSQL connection string in the project ' +
        'environment variables and redeploy. Until then the interface runs from ' +
        'the bundled dataset and reports itself as not connected.',
    }));
  }

  try {
    await app.ready();
  } catch (e) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify({
      error: 'the database is not reachable',
      detail: String((e && e.message) || e),
    }));
  }

  return app.handler(req, res);
};
