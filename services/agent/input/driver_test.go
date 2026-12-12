package input

import (
	"errors"
	"testing"

	"github.com/nebulastream/agent/protocol"
)

type spyDriver struct {
	packets []*protocol.InputPacket
	closed  bool
	err     error
}

func (s *spyDriver) HandlePacket(pkt *protocol.InputPacket) error {
	if s.err != nil {
		return s.err
	}
	copyPkt := *pkt
	s.packets = append(s.packets, &copyPkt)
	return nil
}

func (s *spyDriver) Close() error {
	s.closed = true
	return nil
}

func TestDispatcherProcessRawValidPacket(t *testing.T) {
	spy := &spyDriver{}
	dispatcher := NewDispatcher(spy)

	want := protocol.InputPacket{
		Opcode: protocol.OpcodeMouseMove,
		DeltaX: -32,
		DeltaY: 18,
	}

	if err := dispatcher.ProcessRaw(want.Marshal()); err != nil {
		t.Fatalf("unexpected ProcessRaw error: %v", err)
	}

	if len(spy.packets) != 1 {
		t.Fatalf("expected 1 dispatched packet, got %d", len(spy.packets))
	}
	if *spy.packets[0] != want {
		t.Fatalf("got %+v, want %+v", *spy.packets[0], want)
	}
}

func TestDispatcherRejectsShortPacket(t *testing.T) {
	spy := &spyDriver{}
	dispatcher := NewDispatcher(spy)

	err := dispatcher.ProcessRaw([]byte{0x01, 0x00})
	if !errors.Is(err, protocol.ErrPacketTooShort) {
		t.Fatalf("expected ErrPacketTooShort, got %v", err)
	}
	if len(spy.packets) != 0 {
		t.Fatalf("expected no packets dispatched on malformed input")
	}
}

func TestDispatcherCloseDelegatesToDriver(t *testing.T) {
	spy := &spyDriver{}
	dispatcher := NewDispatcher(spy)

	if err := dispatcher.Close(); err != nil {
		t.Fatalf("unexpected Close error: %v", err)
	}
	if !spy.closed {
		t.Fatalf("expected driver.Close() to be called")
	}
}
