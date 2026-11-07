// A controlled-path benchmark, not a capacity or media-quality assertion.
// TCP carries configuration/results; UDP payload counters exclude IP/UDP overhead.
package main

import (
	"encoding/binary"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"sync"
	"time"
)

type Config struct {
	Protocol string
	Reverse  bool
	Smooth   bool
	Seconds  int
	Mbps     int
	Streams  int
	Size     int
}
type Result struct {
	Config  Config
	Side    string
	Bytes   int64
	Packets int64
	Seconds float64
	Mbps    float64
	Error   string
}

func must(e error) {
	if e != nil {
		panic(e)
	}
}
func report(c net.Conn, cfg Config, side string, bytes, packets int64, elapsed time.Duration) {
	must(json.NewEncoder(c).Encode(Result{Config: cfg, Side: side, Bytes: bytes, Packets: packets, Seconds: elapsed.Seconds(), Mbps: float64(bytes) * 8 / elapsed.Seconds() / 1e6}))
}
func valid(c Config) bool {
	return (c.Protocol == "udp" || c.Protocol == "tcp") && c.Seconds >= 1 && c.Seconds <= 60 && c.Mbps > 0 && c.Mbps <= 20000 && c.Streams >= 1 && c.Streams <= 16 && c.Size >= 64 && c.Size <= 1400
}
func main() {
	listen := flag.String("listen", "", "TCP control bind; UDP uses the following 16 ports")
	connect := flag.String("connect", "", "server host:port")
	cfg := Config{}
	flag.StringVar(&cfg.Protocol, "protocol", "udp", "udp or tcp")
	flag.BoolVar(&cfg.Reverse, "reverse", false, "server to client")
	flag.BoolVar(&cfg.Smooth, "smooth", false, "single-writer per-packet pacing instead of 1ms batches")
	flag.IntVar(&cfg.Seconds, "seconds", 10, "send duration")
	flag.IntVar(&cfg.Mbps, "mbps", 100, "aggregate UDP payload target")
	flag.IntVar(&cfg.Streams, "streams", 4, "UDP streams")
	flag.IntVar(&cfg.Size, "size", 1200, "UDP payload bytes")
	flag.Parse()
	if *listen != "" {
		l, e := net.Listen("tcp", *listen)
		must(e)
		fmt.Println("THROUGHPUT_READY", l.Addr())
		for {
			c, e := l.Accept()
			must(e)
			handle(c)
		}
	}
	if !valid(cfg) {
		panic("invalid configuration")
	}
	c, e := net.DialTimeout("tcp", *connect, 5*time.Second)
	must(e)
	defer c.Close()
	must(c.SetDeadline(time.Now().Add(time.Duration(cfg.Seconds+20) * time.Second)))
	must(json.NewEncoder(c).Encode(cfg))
	run(c, cfg, false)
}
func handle(c net.Conn) {
	defer c.Close()
	defer func() {
		if e := recover(); e != nil {
			fmt.Fprintln(os.Stderr, "THROUGHPUT_ERROR", e)
		}
	}()
	must(c.SetDeadline(time.Now().Add(90 * time.Second)))
	var cfg Config
	must(json.NewDecoder(c).Decode(&cfg))
	if !valid(cfg) {
		panic("invalid configuration")
	}
	run(c, cfg, true)
}
func run(c net.Conn, cfg Config, server bool) {
	send := server == cfg.Reverse
	if cfg.Protocol == "tcp" {
		// The setup decoder may read ahead: wait for server acknowledgement before bulk data.
		if server {
			_, e := c.Write([]byte{1})
			must(e)
		} else {
			b := make([]byte, 1)
			_, e := io.ReadFull(c, b)
			must(e)
		}
		tcp(c, cfg, send, server)
		return
	}
	socks := make([]*net.UDPConn, cfg.Streams)
	targets := make([]*net.UDPAddr, cfg.Streams)
	local := c.LocalAddr().(*net.TCPAddr)
	remote := c.RemoteAddr().(*net.TCPAddr)
	for i := range socks {
		addr := &net.UDPAddr{IP: local.IP}
		if server {
			addr.Port = local.Port + 1 + i
		}
		s, e := net.ListenUDP("udp", addr)
		must(e)
		socks[i] = s
		defer s.Close()
		must(s.SetReadBuffer(4 << 20))
		must(s.SetWriteBuffer(4 << 20))
		must(s.SetDeadline(time.Now().Add(time.Duration(cfg.Seconds+10) * time.Second)))
		if !server {
			targets[i] = &net.UDPAddr{IP: remote.IP, Port: remote.Port + 1 + i}
		}
	}
	// No encoder/decoder buffering can consume data-phase bytes: handshake is one byte.
	if server {
		_, e := c.Write([]byte{1})
		must(e)
		for i, s := range socks {
			b := make([]byte, 16)
			n, a, e := s.ReadFromUDP(b)
			must(e)
			if n != 1 {
				panic("bad UDP handshake")
			}
			targets[i] = a
		}
	} else {
		b := make([]byte, 1)
		_, e := io.ReadFull(c, b)
		must(e)
		for i, s := range socks {
			_, e := s.WriteToUDP([]byte{1}, targets[i])
			must(e)
		}
	}
	if send {
		if !server {
			_, e := c.Write([]byte{1})
			must(e)
		} else {
			b := make([]byte, 1)
			_, e := io.ReadFull(c, b)
			must(e)
		}
	} else {
		if server {
			b := make([]byte, 1)
			_, e := io.ReadFull(c, b)
			must(e)
		} else {
			_, e := c.Write([]byte{1})
			must(e)
		}
	}
	start := time.Now()
	var wg sync.WaitGroup
	var mu sync.Mutex
	var total, packets int64
	if send && cfg.Smooth {
		// One writer bounds busy pacing to one core. Report actual sends if it
		// cannot keep up; never infer bandwidth from the requested rate alone.
		payload := make([]byte, cfg.Size)
		end := start.Add(time.Duration(cfg.Seconds) * time.Second)
		for time.Now().Before(end) {
			next := start.Add(time.Duration(float64(packets) * float64(cfg.Size) * 8 * 1000 / float64(cfg.Mbps)))
			for time.Now().Before(next) {
			}
			if !time.Now().Before(end) {
				break
			}
			i := int(packets % int64(len(socks)))
			binary.BigEndian.PutUint64(payload, uint64(packets))
			n, e := socks[i].WriteToUDP(payload, targets[i])
			must(e)
			total += int64(n)
			packets++
		}
	}
	for i, s := range socks {
		if send && cfg.Smooth {
			break
		}
		wg.Add(1)
		go func(i int, s *net.UDPConn) {
			defer wg.Done()
			var b, p int64
			payload := make([]byte, cfg.Size)
			if send {
				ticker := time.NewTicker(time.Millisecond)
				defer ticker.Stop()
				end := start.Add(time.Duration(cfg.Seconds) * time.Second)
				for now := range ticker.C {
					if !now.Before(end) {
						break
					}
					want := int64(now.Sub(start).Seconds() * float64(cfg.Mbps) * 1e6 / 8 / float64(cfg.Streams))
					for b+int64(cfg.Size) <= want {
						binary.BigEndian.PutUint64(payload, uint64(p))
						n, e := s.WriteToUDP(payload, targets[i])
						must(e)
						b += int64(n)
						p++
					}
				}
			} else {
				must(s.SetReadDeadline(start.Add(time.Duration(cfg.Seconds)*time.Second + 500*time.Millisecond)))
				buf := make([]byte, 65536)
				for {
					n, a, e := s.ReadFromUDP(buf)
					if e != nil {
						if ne, ok := e.(net.Error); ok && ne.Timeout() {
							break
						}
						must(e)
					}
					if a.IP.Equal(targets[i].IP) && a.Port == targets[i].Port && n == cfg.Size {
						b += int64(n)
						p++
					}
				}
			}
			mu.Lock()
			total += b
			packets += p
			mu.Unlock()
		}(i, s)
	}
	wg.Wait()
	elapsed := time.Duration(cfg.Seconds) * time.Second
	result := Result{cfg, "client", total, packets, elapsed.Seconds(), float64(total) * 8 / elapsed.Seconds() / 1e6, ""}
	if server {
		result.Side = "server"
		must(json.NewEncoder(c).Encode(result))
	} else {
		var other Result
		must(json.NewDecoder(c).Decode(&other))
		must(json.NewEncoder(os.Stdout).Encode(result))
		must(json.NewEncoder(os.Stdout).Encode(other))
	}
}
func tcp(c net.Conn, cfg Config, send, server bool) {
	start := time.Now()
	var total int64
	b := make([]byte, 64<<10)
	if send {
		end := start.Add(time.Duration(cfg.Seconds) * time.Second)
		for time.Now().Before(end) {
			n, e := c.Write(b)
			must(e)
			total += int64(n)
		}
		must(c.(*net.TCPConn).CloseWrite())
	} else {
		var e error
		total, e = io.Copy(io.Discard, c)
		must(e)
	}
	elapsed := time.Since(start)
	r := Result{cfg, "client", total, 0, elapsed.Seconds(), float64(total) * 8 / elapsed.Seconds() / 1e6, ""}
	if server {
		r.Side = "server"
		if !send {
			must(json.NewEncoder(c).Encode(r))
		}
		must(json.NewEncoder(os.Stdout).Encode(r))
	} else {
		must(json.NewEncoder(os.Stdout).Encode(r))
		if send {
			var other Result
			must(json.NewDecoder(c).Decode(&other))
			must(json.NewEncoder(os.Stdout).Encode(other))
		}
	}
}
