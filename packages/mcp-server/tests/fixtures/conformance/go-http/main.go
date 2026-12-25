// A synthetic Go service for the security conformance suite: two handlers
// that pass request input to a sink, and one that does not. Written for this
// repository; no third-party code.
package main

import (
	"database/sql"
	"net/http"
	"os/exec"
)

var db *sql.DB

// runHandler runs a query parameter as a shell command (CWE-78).
func runHandler(w http.ResponseWriter, r *http.Request) {
	cmd := r.URL.Query().Get("cmd")
	out, _ := exec.Command("sh", "-c", cmd).Output()
	w.Write(out)
}

// userHandler builds SQL from a form value (CWE-89).
func userHandler(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	rows, err := db.Query("SELECT name FROM users WHERE id = " + id)
	if err == nil {
		rows.Close()
	}
}

// safeHandler passes the same form value as a query parameter.
func safeHandler(w http.ResponseWriter, r *http.Request) {
	id := r.FormValue("id")
	rows, err := db.Query("SELECT name FROM users WHERE id = ?", id)
	if err == nil {
		rows.Close()
	}
}

func main() {
	http.HandleFunc("/run", runHandler)
	http.HandleFunc("/user", userHandler)
	http.HandleFunc("/safe", safeHandler)
	_ = http.ListenAndServe(":8080", nil)
}
