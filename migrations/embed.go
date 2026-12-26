// Package migrations holds the SQL schema, applied in filename order by internal/db.
package migrations

import "embed"

//go:embed *.sql
var FS embed.FS
