package protocol

import "testing"

func TestInputPacketRoundTrip(t *testing.T) {
	cases := []struct {
		name string
		pkt  InputPacket
	}{
		{
			name: "KeyDown W",
			pkt:  InputPacket{Opcode: OpcodeKeyDown, Code: 17},
		},
		{
			name: "KeyUp Space",
			pkt:  InputPacket{Opcode: OpcodeKeyUp, Code: 57},
		},
		{
			name: "MouseMove negative deltas",
			pkt:  InputPacket{Opcode: OpcodeMouseMove, DeltaX: -120, DeltaY: 45},
		},
		{
			name: "MouseDown Right",
			pkt:  InputPacket{Opcode: OpcodeMouseDown, Code: MouseButtonRight},
		},
		{
			name: "MouseWheel scroll down",
			pkt:  InputPacket{Opcode: OpcodeMouseWheel, Extra: -1},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			raw := tc.pkt.Marshal()
			if len(raw) != 9 {
				t.Fatalf("expected 9-byte wire packet, got %d", len(raw))
			}

			var decoded InputPacket
			if err := decoded.Unmarshal(raw); err != nil {
				t.Fatalf("unexpected unmarshal error: %v", err)
			}

			if decoded != tc.pkt {
				t.Fatalf("round-trip mismatch: got %+v, want %+v", decoded, tc.pkt)
			}
		})
	}
}

func TestUnmarshalShortPacket(t *testing.T) {
	for size := 0; size < 9; size++ {
		var pkt InputPacket
		err := pkt.Unmarshal(make([]byte, size))
		if err != ErrPacketTooShort {
			t.Fatalf("size=%d: expected ErrPacketTooShort, got %v", size, err)
		}
	}
}
