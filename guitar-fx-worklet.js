// ELEVART GUITAR FX — motor DSP (AudioWorklet, thread de áudio)
// Prototype 0.1 — overdrive real, sem IA, sem efeito decorativo.
//
// Cadeia: entrada -> DC blocker -> pré-ganho (Drive) -> saturação tanh
//         -> Tone (passa-baixas de 1 polo) -> compensação -> Output
//         -> limitador de teto (anti-clipping) -> saída
// Bypass com crossfade curto (sem clique). Parâmetros suavizados aqui
// dentro para não gerar ruído de zipper quando o músico gira o botão.

class ElevartOverdrive extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "drive",   defaultValue: 0.35, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "tone",    defaultValue: 0.6,  minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "output",  defaultValue: 0.7,  minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "bypass",  defaultValue: 0,    minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "channel", defaultValue: 0,    minValue: 0, maxValue: 2, automationRate: "k-rate" }
    ];
  }

  constructor() {
    super();
    this.dcX = 0; this.dcY = 0;          // DC blocker
    this.lp = 0;                          // estado do Tone
    this.driveS = 0.35; this.toneS = 0.6; this.outS = 0.7; this.bypS = 0;
    this.peakIn = 0; this.peakOut = 0; this.clips = 0; this.blocks = 0;
  }

  process(inputs, outputs, params) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;
    const frames = output[0].length;
    const inL = input && input.length > 0 ? input[0] : null;
    const inR = input && input.length > 1 ? input[1] : inL;

    const driveT = params.drive[0], toneT = params.tone[0];
    const outT = params.output[0], bypT = params.bypass[0];
    const chan = Math.round(params.channel[0]);

    // Suavização por bloco (~128 amostras): rápido o bastante p/ tocar,
    // lento o bastante p/ não estalar.
    const k = 0.25;
    this.driveS += (driveT - this.driveS) * k;
    this.toneS += (toneT - this.toneS) * k;
    this.outS += (outT - this.outS) * k;
    this.bypS += (bypT - this.bypS) * 0.35; // crossfade do bypass

    const preGain = 1 + this.driveS * this.driveS * 39;      // 1x .. 40x
    const makeup = 1 / (1 + this.driveS * 2.2);               // compensa volume
    const outGain = this.outS * this.outS * 1.6;              // curva musical
    // Tone: 700 Hz (fechado) .. 9 kHz (aberto), 1 polo
    const fc = 700 * Math.pow(9000 / 700, this.toneS);
    const a = 1 - Math.exp(-2 * Math.PI * fc / sampleRate);
    const wetMix = 1 - this.bypS;

    for (let i = 0; i < frames; i++) {
      let x = 0;
      if (inL) {
        if (chan === 1) x = inR[i];
        else if (chan === 2) x = (inL[i] + inR[i]) * 0.5;
        else x = inL[i];
      }
      const ax = Math.abs(x);
      if (ax > this.peakIn) this.peakIn = ax;

      // DC blocker (remove offset da interface)
      const dc = x - this.dcX + 0.995 * this.dcY;
      this.dcX = x; this.dcY = dc;

      // Overdrive: saturação suave assimétrica leve (caráter de válvula,
      // sem afirmar modelagem de amplificador real)
      let y = Math.tanh(dc * preGain + 0.08 * this.driveS) - Math.tanh(0.08 * this.driveS);
      y *= makeup;

      // Tone
      this.lp += a * (y - this.lp);
      y = this.lp;

      y *= outGain;

      // Limitador de teto honesto: acima de 0.95 comprime suave;
      // conta quantas amostras chegariam clipadas sem ele.
      if (Math.abs(y) > 1) this.clips++;
      y = 0.95 * Math.tanh(y / 0.95);

      const mixed = x * this.bypS + y * wetMix;
      const am = Math.abs(mixed);
      if (am > this.peakOut) this.peakOut = am;
      for (let c = 0; c < output.length; c++) output[c][i] = mixed;
    }

    // Medidores: ~15x/s, nunca por amostra (thread principal leve)
    if (++this.blocks >= 24) {
      this.blocks = 0;
      this.port.postMessage({ peakIn: this.peakIn, peakOut: this.peakOut, clips: this.clips });
      this.peakIn = 0; this.peakOut = 0; this.clips = 0;
    }
    return true;
  }
}

registerProcessor("elevart-overdrive", ElevartOverdrive);
