import express from 'express';
import { db } from './db';
import { escapeHtml } from './escape';

const app = express();

app.get('/items', (req, res) => {
  const sql = 'SELECT id, title FROM items WHERE owner = ' + req.query.owner;
  db.query(sql, (err, rows) => res.json(rows));
});

app.get('/hello', (req, res) => {
  res.send('<p>' + escapeHtml(String(req.query.name)) + '</p>');
});

export default app;
