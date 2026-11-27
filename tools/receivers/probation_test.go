package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/pion/interceptor"
	"github.com/pion/webrtc/v4"
)

func TestReceiveNegotiatesVideoProbation(t *testing.T) {
	media := &webrtc.MediaEngine{}
	if err := media.RegisterDefaultCodecs(); err != nil {
		t.Fatal(err)
	}
	registry := &interceptor.Registry{}
	registry.Add(feedbackFactory{})
	if err := webrtc.RegisterDefaultInterceptors(media, registry); err != nil {
		t.Fatal(err)
	}
	api := webrtc.NewAPI(webrtc.WithMediaEngine(media), webrtc.WithInterceptorRegistry(registry))
	upgrader := websocket.Upgrader{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		ws, err := upgrader.Upgrade(w, req, nil)
		if err != nil {
			return
		}
		defer ws.Close()
		for {
			var message M
			if ws.ReadJSON(&message) != nil {
				return
			}
			var result M
			switch message["method"] {
			case "createTransport":
				result = M{
					"id":            "receive",
					"iceParameters": M{"usernameFragment": "remote", "password": strings.Repeat("a", 24)},
					"dtlsParameters": M{"fingerprints": []any{
						M{"algorithm": "sha-256", "value": strings.Repeat("AB:", 31) + "AB"},
					}},
				}
			case "consume":
				twcc := list(obj(obj(message["data"])["rtpCapabilities"])["headerExtensions"])[0]
				result = M{"id": "camera-consumer", "kind": "video", "producerId": "camera",
					"rtpParameters": M{
						"codecs":           []any{M{"payloadType": 96, "rtcpFeedback": []any{M{"type": "transport-cc"}}}},
						"encodings":        []any{M{"ssrc": 5678}},
						"headerExtensions": []any{M{"id": obj(twcc)["preferredId"], "uri": transportCCURI}},
					},
				}
			}
			if ws.WriteJSON(M{"id": message["id"], "result": result}) != nil {
				return
			}
		}
	}))
	defer server.Close()
	ws, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.Close()

	pc, paths, err := receive(api, &signal{ws: ws, durations: M{}},
		[]any{M{"id": "camera", "kind": "video"}}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	defer closeReceiver(pc)
	defer sessions.Delete(pc)
	if len(paths) != 1 || paths[0].Producer != "camera" {
		t.Fatalf("expected only the camera in delivery accounting, got %d paths", len(paths))
	}

	answer, err := pc.RemoteDescription().Unmarshal()
	if err != nil {
		t.Fatal(err)
	}
	for _, section := range answer.MediaDescriptions {
		if mid, _ := section.Attribute("mid"); mid == "probator" {
			if section.MediaName.Media != "video" || strings.Join(section.MediaName.Formats, " ") != "127" {
				t.Fatalf("unexpected probator media description: %v", section.MediaName)
			}
			if ssrc, _ := section.Attribute("ssrc"); !strings.HasPrefix(ssrc, "1234 ") {
				t.Fatalf("unexpected probator SSRC: %q", ssrc)
			}
			extmap, _ := section.Attribute("extmap")
			if !strings.HasSuffix(extmap, " "+transportCCURI) {
				t.Fatalf("probator requires negotiated transport-cc extension, got %q", extmap)
			}
			return
		}
	}
	t.Fatal("receiver did not negotiate the Worker's probation stream")
}
