package notifications

import (
	"context"
	"fmt"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"

	"github.com/OcheOps/visa-watcher/internal/auth"
)

type Sender interface {
	Send(ctx context.Context, target string, msg Message) error
}

type EmailSender struct {
	Host     string
	Port     int
	Username string
	Password string
	From     string
}

func (e *EmailSender) Send(ctx context.Context, to string, msg Message) error {
	from, err := mail.ParseAddress(e.From)
	if err != nil {
		return fmt.Errorf("EMAIL_FROM: %w", err)
	}
	rcpt, err := mail.ParseAddress(to)
	if err != nil {
		return Permanent(fmt.Errorf("bad recipient: %w", err))
	}

	var b strings.Builder
	headers := [][2]string{
		{"From", from.String()},
		{"To", rcpt.String()},
		{"Subject", mime.QEncoding.Encode("utf-8", msg.Subject)},
		{"Date", time.Now().Format(time.RFC1123Z)},
		{"Message-ID", fmt.Sprintf("<%s@%s>", auth.RandomString(12), domainOf(from.Address))},
		{"MIME-Version", "1.0"},
		{"Content-Type", "text/plain; charset=utf-8"},
		{"Content-Transfer-Encoding", "8bit"},
	}
	for _, h := range headers {
		fmt.Fprintf(&b, "%s: %s\r\n", h[0], h[1])
	}
	b.WriteString("\r\n")
	b.WriteString(strings.ReplaceAll(msg.Text, "\n", "\r\n"))

	addr := net.JoinHostPort(e.Host, strconv.Itoa(e.Port))
	var a smtp.Auth
	if e.Username != "" {
		a = smtp.PlainAuth("", e.Username, e.Password, e.Host)
	}
	// net/smtp has no context support; bound it with a deadline on our side.
	done := make(chan error, 1)
	go func() { done <- smtp.SendMail(addr, a, from.Address, []string{rcpt.Address}, []byte(b.String())) }()
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

func domainOf(addr string) string {
	if i := strings.LastIndexByte(addr, '@'); i >= 0 {
		return addr[i+1:]
	}
	return "localhost"
}

// PermanentError marks failures that retrying won't fix (bad address, chat blocked the bot).
type PermanentError struct{ Err error }

func (p PermanentError) Error() string { return p.Err.Error() }
func (p PermanentError) Unwrap() error { return p.Err }

func Permanent(err error) error { return PermanentError{Err: err} }
