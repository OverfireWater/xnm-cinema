//go:build qingju_testkey

package update

// Set via -ldflags -X only for isolated test builds. An empty key fails closed.
var testPublicKey string

func publicKey() string { return testPublicKey }
