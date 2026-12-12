import { Opcodes, MouseButtons, serializeInput } from './protocol.js';

// Complete KeyboardEvent.code -> Linux kernel evdev keycode mapping (input-event-codes.h)
export const KEY_MAP = {
  Escape: 1,
  Digit1: 2,
  Digit2: 3,
  Digit3: 4,
  Digit4: 5,
  Digit5: 6,
  Digit6: 7,
  Digit7: 8,
  Digit8: 9,
  Digit9: 10,
  Digit0: 11,
  Minus: 12,
  Equal: 13,
  Backspace: 14,
  Tab: 15,
  KeyQ: 16,
  KeyW: 17,
  KeyE: 18,
  KeyR: 19,
  KeyT: 20,
  KeyY: 21,
  KeyU: 22,
  KeyI: 23,
  KeyO: 24,
  KeyP: 25,
  BracketLeft: 26,
  BracketRight: 27,
  Enter: 28,
  ControlLeft: 29,
  KeyA: 30,
  KeyS: 31,
  KeyD: 32,
  KeyF: 33,
  KeyG: 34,
  KeyH: 35,
  KeyJ: 36,
  KeyK: 37,
  KeyL: 38,
  Semicolon: 39,
  Quote: 40,
  Backquote: 41,
  ShiftLeft: 42,
  Backslash: 43,
  KeyZ: 44,
  KeyX: 45,
  KeyC: 46,
  KeyV: 47,
  KeyB: 48,
  KeyN: 49,
  KeyM: 50,
  Comma: 51,
  Period: 52,
  Slash: 53,
  ShiftRight: 54,
  AltLeft: 56,
  Space: 57,
  CapsLock: 58,
  F1: 59,
  F2: 60,
  F3: 61,
  F4: 62,
  F5: 63,
  F6: 64,
  F7: 65,
  F8: 66,
  F9: 67,
  F10: 68,
  F11: 87,
  F12: 88,
  ControlRight: 97,
  AltRight: 100,
  Home: 102,
  ArrowUp: 103,
  PageUp: 104,
  ArrowLeft: 105,
  ArrowRight: 106,
  End: 107,
  ArrowDown: 108,
  PageDown: 109,
  Insert: 110,
  Delete: 111,
  MetaLeft: 125,
  MetaRight: 126
};

export class InputManager {
  /**
   * @param {HTMLElement} targetElement - Video player or canvas container
   * @param {RTCDataChannel} dataChannel - Active WebRTC DataChannel
   */
  constructor(targetElement, dataChannel) {
    this.target = targetElement;
    this.dc = dataChannel;
    this.isPointerLocked = false;
    this.pressedKeys = new Set();
    this.pressedButtons = new Set();
    this.bindEvents();
  }

  setDataChannel(dc) {
    this.dc = dc;
  }

  requestPointerLock() {
    this.target.requestPointerLock =
      this.target.requestPointerLock ||
      this.target.mozRequestPointerLock ||
      this.target.webkitRequestPointerLock;
    if (this.target.requestPointerLock) {
      this.target.requestPointerLock();
    }
  }

  /**
   * Releases any held keys or mouse buttons to prevent stuck inputs on blur/unlock/disconnect
   */
  releaseAllInputs() {
    for (const linuxCode of this.pressedKeys) {
      this.send(serializeInput(Opcodes.KeyUp, linuxCode));
    }
    this.pressedKeys.clear();

    for (const btn of this.pressedButtons) {
      this.send(serializeInput(Opcodes.MouseUp, btn));
    }
    this.pressedButtons.clear();
  }

  mapMouseButton(button) {
    if (button === 1) return MouseButtons.Middle;
    if (button === 2) return MouseButtons.Right;
    return MouseButtons.Left;
  }

  bindEvents() {
    // 1. Pointer Lock Change Listeners
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = this.isPointerLocked;
      this.isPointerLocked = document.pointerLockElement === this.target;
      if (wasLocked && !this.isPointerLocked) {
        this.releaseAllInputs();
      }
    });

    // Release held keys when browser tab loses focus
    window.addEventListener('blur', () => this.releaseAllInputs());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.releaseAllInputs();
      }
    });

    // 2. Mouse Move with raw relative delta
    window.addEventListener('mousemove', (e) => {
      if (!this.isPointerLocked || !this.isChannelOpen()) return;
      const dx = Math.round(e.movementX || 0);
      const dy = Math.round(e.movementY || 0);
      if (dx !== 0 || dy !== 0) {
        this.send(serializeInput(Opcodes.MouseMove, 0, dx, dy));
      }
    });

    // 3. Mouse Click (Down/Up)
    this.target.addEventListener('mousedown', (e) => {
      if (!this.isPointerLocked) {
        this.requestPointerLock();
      }
      if (!this.isChannelOpen()) return;

      const btn = this.mapMouseButton(e.button);
      this.pressedButtons.add(btn);
      this.send(serializeInput(Opcodes.MouseDown, btn));
      e.preventDefault();
    });

    window.addEventListener('mouseup', (e) => {
      const btn = this.mapMouseButton(e.button);
      if (!this.pressedButtons.has(btn)) return;
      this.pressedButtons.delete(btn);
      if (this.isChannelOpen()) {
        this.send(serializeInput(Opcodes.MouseUp, btn));
      }
      e.preventDefault();
    });

    // Disable context menu on right click inside player
    this.target.addEventListener('contextmenu', (e) => e.preventDefault());

    // 4. Mouse Wheel
    this.target.addEventListener('wheel', (e) => {
      if (!this.isChannelOpen()) return;
      const delta = Math.sign(e.deltaY);
      this.send(serializeInput(Opcodes.MouseWheel, 0, 0, 0, delta));
      e.preventDefault();
    });

    // 5. Keyboard Events (strictly Linux evdev scancodes, no e.keyCode fallback)
    window.addEventListener('keydown', (e) => {
      if (!this.isChannelOpen()) return;
      const linuxCode = KEY_MAP[e.code];
      if (linuxCode === undefined) return;

      if (!e.repeat) {
        this.pressedKeys.add(linuxCode);
        this.send(serializeInput(Opcodes.KeyDown, linuxCode));
      }

      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      const linuxCode = KEY_MAP[e.code];
      if (linuxCode === undefined) return;

      this.pressedKeys.delete(linuxCode);
      if (this.isChannelOpen()) {
        this.send(serializeInput(Opcodes.KeyUp, linuxCode));
      }
    });
  }

  isChannelOpen() {
    return this.dc && this.dc.readyState === 'open';
  }

  send(buffer) {
    if (this.isChannelOpen()) {
      this.dc.send(buffer);
    }
  }
}
