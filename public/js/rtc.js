// WebRTC-Verbindung zwischen zwei Personen.
//
// Trick für „erst Stimme, dann Kamera“: Beim Aufbau wird neben Audio schon ein
// leerer Video-Kanal (sendrecv, ohne Spur) ausgehandelt. Nach dem Match wird
// per replaceTrack() die Kamera eingesetzt – ohne neue Verhandlung. Vor dem
// Match wird also nie ein Kamerabild gesendet.

const MAX_RESTARTS = 3;

export class Call {
  constructor({ iceServers, relayOnly, audioTrack, initiator, sendSignal, onTrack, onStateChange }) {
    this.audioTrack = audioTrack;
    this.initiator = initiator;
    this.sendSignal = sendSignal;
    this.videoSender = null;
    this.pendingCandidates = [];
    this.queue = Promise.resolve();
    this.closed = false;
    this.wasConnected = false;
    this.restarts = 0;

    // „relay“: nur über den TURN-Server, die andere Seite sieht unsere IP-Adresse nicht
    const pc = new RTCPeerConnection({ iceServers, iceTransportPolicy: relayOnly ? 'relay' : 'all' });
    this.pc = pc;
    pc.onicecandidate = (e) => {
      if (e.candidate) sendSignal({ candidate: e.candidate.toJSON() });
    };
    pc.ontrack = (e) => onTrack(e.track);
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') {
        this.wasConnected = true;
        this.restarts = 0;
      }
      // Riss ein laufendes Gespräch ab (z. B. WLAN kurz weg), neu verbinden
      if (s === 'failed' && this.wasConnected && this.restarts < MAX_RESTARTS) {
        this.restarts++;
        if (initiator) this.restart().catch((err) => console.warn('Neu verbinden', err));
        onStateChange('disconnected');
        return;
      }
      onStateChange(s);
    };
  }

  // Nur eine Seite darf das anstoßen, sonst kreuzen sich die Angebote.
  async restart() {
    const offer = await this.pc.createOffer({ iceRestart: true });
    if (this.closed) return;
    await this.pc.setLocalDescription(offer);
    this.sendSignal({ sdp: this.pc.localDescription.toJSON() });
  }

  async start() {
    const pc = this.pc;
    pc.addTransceiver(this.audioTrack, { direction: 'sendrecv' });
    this.videoSender = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    this.sendSignal({ sdp: pc.localDescription.toJSON() });
  }

  // Signale strikt nacheinander verarbeiten, sonst gibt es Wettläufe zwischen
  // Beschreibung und ICE-Kandidaten.
  handleSignal(data) {
    this.queue = this.queue.then(() => this.processSignal(data)).catch((err) => {
      console.warn('Signalfehler', err);
    });
    return this.queue;
  }

  async processSignal(data) {
    if (this.closed) return;
    const pc = this.pc;
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      if (data.sdp.type === 'offer') {
        for (const t of pc.getTransceivers()) {
          t.direction = 'sendrecv';
          if (t.receiver.track.kind === 'audio') await t.sender.replaceTrack(this.audioTrack);
          if (t.receiver.track.kind === 'video') this.videoSender = t.sender;
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendSignal({ sdp: pc.localDescription.toJSON() });
      }
      for (const c of this.pendingCandidates.splice(0)) {
        await pc.addIceCandidate(c).catch(() => {});
      }
    } else if (data.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else this.pendingCandidates.push(data.candidate);
    }
  }

  async setVideoTrack(track) {
    if (this.videoSender && !this.closed) await this.videoSender.replaceTrack(track);
  }

  close() {
    this.closed = true;
    this.pc.onicecandidate = null;
    this.pc.ontrack = null;
    this.pc.onconnectionstatechange = null;
    this.pc.close();
  }
}
