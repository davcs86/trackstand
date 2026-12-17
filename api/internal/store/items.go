// Package store holds the service's queries, written for SQLite.
package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	kitstore "github.com/davcs86/homelab-tenant-kit/go/store"
)

// Item is one row of items.
type Item struct {
	ID    string
	Title string
}

// ErrItemExists is CreateItemTx's answer when the id is taken.
var ErrItemExists = errors.New("store: the item exists")

// CreateItemTx adds an item with the client's id in tx; it never replaces one.
func CreateItemTx(ctx context.Context, tx *sql.Tx, id, title string) (Item, error) {
	it := Item{ID: id, Title: title}
	if _, err := tx.ExecContext(ctx, `INSERT INTO items (id, title, created_at) VALUES (?, ?, ?)`,
		it.ID, it.Title, time.Now().Unix()); err != nil {
		if kitstore.IsUniqueViolation(err) {
			return Item{}, ErrItemExists
		}
		return Item{}, fmt.Errorf("store: create item: %w", err)
	}
	return it, nil
}

// ListItems returns every item.
func ListItems(ctx context.Context, db *kitstore.DB) ([]Item, error) {
	rows, err := db.Reader().QueryContext(ctx, `SELECT id, title FROM items ORDER BY created_at, id`)
	if err != nil {
		return nil, fmt.Errorf("store: list items: %w", err)
	}
	defer rows.Close()
	var out []Item
	for rows.Next() {
		var it Item
		if err := rows.Scan(&it.ID, &it.Title); err != nil {
			return nil, fmt.Errorf("store: list items: %w", err)
		}
		out = append(out, it)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("store: list items: %w", err)
	}
	return out, nil
}
