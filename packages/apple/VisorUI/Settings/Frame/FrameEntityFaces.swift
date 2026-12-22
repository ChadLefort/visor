import SwiftUI
import VisorKit

struct FrameCardHeaderRow: View {
  let card: FrameCard
  let name: String
  var option: FrameEntityOption?
  var status: String?
  var chevron = false
  var chipTint: Color?
  var chipBackground: Color?

  var body: some View {
    HStack(alignment: .top, spacing: 12) {
      RoundedRectangle(cornerRadius: 11)
        .fill(chipBackground ?? Palette.text.opacity(0.08))
        .frame(width: 48, height: 48)
        .overlay {
          FrameCardIconView(kind: card.kind, customIcon: card.icon, entityKind: option?.kind, size: 24)
            .foregroundStyle(chipTint ?? Palette.muted)
        }

      VStack(alignment: .leading, spacing: 0) {
        HStack(spacing: 8) {
          Text(name)
            .font(.system(size: 21, weight: .medium))
            .foregroundStyle(Palette.text)
            .lineLimit(1)

          Spacer(minLength: 0)

          if chevron {
            Image(systemName: "chevron.right")
              .font(.system(size: 16, weight: .medium))
              .foregroundStyle(Palette.dim)
          }
        }
        .frame(height: 26)

        if let status {
          Text(status)
            .font(.system(size: 17))
            .foregroundStyle(Palette.muted)
            .lineLimit(1)
            .frame(height: 22)
        }
      }
      .frame(height: 48, alignment: status == nil ? .center : .top)
    }
    .frame(height: 48)
  }
}

struct FrameLightFace: View {
  let card: FrameCard
  let name: String
  var option: FrameEntityOption?
  let live: FrameLive
  let bar: Bool

  var body: some View {
    let entity = live.home?.entities.first { $0.id == card.entity }
    let isOn = (entity?.state ?? option?.state ?? "on") != "off"
    let level = isOn ? Int((entity?.brightness ?? 27).rounded()) : 0
    let bulbColor = FrameColorParse.color(FrameCardMetrics.bulbColorHex(entity))
    let steps = card.steps ?? FrameRules.server.lightSteps

    VStack(alignment: .leading, spacing: 12) {
      FrameCardHeaderRow(
        card: card, name: name, option: option, status: isOn ? "\(level)%" : "Off", chevron: true,
        chipTint: isOn ? bulbColor : Palette.muted,
        chipBackground: isOn ? bulbColor.opacity(0.16) : Palette.text.opacity(0.08))

      if bar {
        GeometryReader { proxy in
          let barWidth = min(56, proxy.size.width * 0.45)

          ZStack(alignment: .bottom) {
            RoundedRectangle(cornerRadius: 13).fill(Palette.panelDark)
            Rectangle().fill(bulbColor).frame(height: proxy.size.height * CGFloat(level) / 100)

            ForEach(steps, id: \.self) { step in
              Rectangle()
                .fill(Palette.border)
                .frame(width: barWidth * 0.5, height: 2)
                .offset(y: -proxy.size.height * CGFloat(step) / 100)
            }
          }
          .frame(width: barWidth)
          .clipShape(.rect(cornerRadius: 13))
        }
      } else {
        GeometryReader { proxy in
          ZStack(alignment: .leading) {
            Capsule().fill(Palette.panelDark)
            Rectangle().fill(bulbColor).frame(width: proxy.size.width * CGFloat(level) / 100)

            ForEach(steps, id: \.self) { step in
              Rectangle()
                .fill(Palette.border)
                .frame(width: 2, height: 11)
                .offset(x: proxy.size.width * CGFloat(step) / 100 - 1)
            }
          }
          .clipShape(.capsule)
        }
        .frame(height: 22)
      }

      if FrameCardMetrics.stepButtons(w: card.w, h: card.h) {
        HStack(spacing: 8) {
          ForEach(steps, id: \.self) { step in
            let active = abs(step - level) <= 2

            Text("\(step)")
              .font(.mono(18, weight: .medium))
              .foregroundStyle(active ? Palette.accent : Palette.text)
              .frame(maxWidth: .infinity)
              .frame(height: 48)
              .background(active ? Palette.panelLight : Palette.panel, in: .rect(cornerRadius: 12))
              .overlay(
                RoundedRectangle(cornerRadius: 12)
                  .strokeBorder(active ? Palette.accent.opacity(0.45) : Palette.border, lineWidth: 1))
          }
        }
      }
    }
    .padding(.top, 14)
    .padding(.horizontal, 18)
    .padding(.bottom, 12)
  }
}

struct FrameSensorFace: View {
  let card: FrameCard
  let name: String
  var option: FrameEntityOption?
  let live: FrameLive
  let showGraph: Bool

  private static let sampleDay: [Double] = [44, 42, 41, 41, 43, 47, 52, 56, 58, 57, 54, 50, 47, 45]

  var body: some View {
    let status = deviceStatusText(card: card, option: option, live: live)
    let rawPoints = live.history?[card.entity ?? ""]?.points.compactMap { $0.count >= 2 ? $0[1] : nil }
    let values = (rawPoints?.isEmpty == false ? rawPoints : nil) ?? Self.sampleDay

    ZStack(alignment: .bottomTrailing) {
      VStack(alignment: .leading, spacing: 12) {
        FrameCardHeaderRow(card: card, name: name, option: option, status: status, chevron: true)
        Spacer(minLength: 0)
      }
      .padding(.top, 14)
      .padding(.horizontal, 18)
      .padding(.bottom, 12)

      if showGraph {
        GeometryReader { proxy in
          let graphW = proxy.size.width * 0.62
          let graphH = proxy.size.height * 0.62

          sensorGraph(values: values)
            .frame(width: graphW, height: graphH)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
        }
      }
    }
  }

  private func sensorGraph(values: [Double]) -> some View {
    let low = values.min() ?? 0
    let span = max((values.max() ?? 1) - low, 1)

    return Canvas { context, size in
      guard values.count >= 2 else { return }

      let pts = values.enumerated().map { idx, val in
        CGPoint(
          x: CGFloat(idx) / CGFloat(values.count - 1) * size.width,
          y: size.height * (0.95 - CGFloat((val - low) / span) * 0.75))
      }

      var line = Path()
      line.move(to: pts[0])
      for idx in 1..<pts.count {
        let p0 = pts[idx - 1]
        let pb = idx >= 2 ? pts[idx - 2] : p0
        let p1 = pts[idx]
        let pn = idx + 1 < pts.count ? pts[idx + 1] : p1
        let c1 = CGPoint(x: p0.x + (p1.x - pb.x) / 6, y: p0.y + (p1.y - pb.y) / 6)
        let c2 = CGPoint(x: p1.x - (pn.x - p0.x) / 6, y: p1.y - (pn.y - p0.y) / 6)
        line.addCurve(to: p1, control1: c1, control2: c2)
      }

      var area = line
      area.addLine(to: CGPoint(x: size.width, y: size.height))
      area.addLine(to: CGPoint(x: 0, y: size.height))
      area.closeSubpath()

      context.fill(area, with: .color(Palette.accent.opacity(0.25)))
      context.stroke(line, with: .color(Palette.accent), lineWidth: 2)
    }
    .mask(
      LinearGradient(
        stops: [.init(color: .clear, location: 0), .init(color: .white, location: 0.18)],
        startPoint: .leading, endPoint: .trailing))
  }
}

struct FrameEntityTileFace: View {
  let card: FrameCard
  let name: String
  var option: FrameEntityOption?
  let live: FrameLive

  var body: some View {
    let domain = FrameEditor.entityDomain(card.entity ?? "")
    let entity = live.home?.entities.first { $0.id == card.entity }
    let state = (entity?.state ?? option?.state ?? "").lowercased()
    let chipTint: Color = domain == "light" ? Palette.yellow : domain == "climate" ? Palette.blue : Palette.muted
    let chipBg: Color =
      domain == "light"
      ? Palette.yellow.opacity(0.16)
      : domain == "climate" ? Palette.panelDark : Palette.text.opacity(0.08)

    VStack(alignment: .leading, spacing: 12) {
      FrameCardHeaderRow(
        card: card, name: name, option: option,
        status: deviceStatusText(card: card, option: option, live: live),
        chevron: true, chipTint: chipTint, chipBackground: chipBg)

      controlRow(domain: domain, entity: entity, state: state)
      Spacer(minLength: 0)
    }
    .padding(.top, 14)
    .padding(.horizontal, 18)
    .padding(.bottom, 12)
  }

  @ViewBuilder
  private func controlRow(domain: String, entity: FrameEntity?, state: String) -> some View {
    switch domain {
    case "vacuum":
      if card.controls == true {
        HStack(spacing: 10) {
          ForEach(["play.fill", "stop.fill", "house.fill", "scope"], id: \.self) { symbol in
            squareButton(symbol)
          }
        }
      } else {
        let routines = Array((entity?.routines ?? []).prefix(2))
        if routines.isEmpty {
          actionPill("Start")
        } else {
          HStack(spacing: 8) {
            ForEach(routines) { routine in actionPill(routine.name) }
          }
        }
      }
    case "cover":
      HStack(spacing: 10) {
        squareButton("arrow.up")
        if entity?.canStop == true { squareButton("stop.fill") }
        squareButton("arrow.down")
      }
    case "lock":
      actionPill(state == "locked" ? "Unlock" : "Lock")
    case "media_player":
      actionPill(state == "playing" ? "Pause" : "Play")
    case "scene", "script":
      actionPill("Run")
    case "switch", "fan", "light", "input_boolean":
      let on = state == "on"
      Capsule()
        .fill(on ? Palette.accent : Palette.border)
        .frame(width: 64, height: 36)
        .overlay(alignment: on ? .trailing : .leading) {
          Circle().fill(Palette.text).frame(width: 28, height: 28).padding(4)
        }
    default:
      EmptyView()
    }
  }

  private func squareButton(_ symbol: String) -> some View {
    RoundedRectangle(cornerRadius: 11)
      .fill(Palette.text.opacity(0.08))
      .frame(width: 40, height: 40)
      .overlay { Image(systemName: symbol).font(.system(size: 18)).foregroundStyle(Palette.text) }
  }

  private func actionPill(_ title: String) -> some View {
    Text(title)
      .font(.system(size: 18, weight: .medium))
      .foregroundStyle(Palette.text)
      .lineLimit(1)
      .frame(maxWidth: .infinity)
      .frame(height: 48)
      .padding(.horizontal, 8)
      .background(Palette.panelDark, in: .rect(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.border, lineWidth: 1))
  }
}

struct FrameClimateDialFace: View {
  let card: FrameCard
  let live: FrameLive
  let chips: Bool

  private static let modes: [(mode: String, symbol: String)] = [
    ("off", "power"),
    ("heat", "flame"),
    ("cool", "snowflake"),
    ("fan_only", "fan"),
  ]

  var body: some View {
    let entity = live.home?.entities.first { $0.id == card.entity }
    let state = entity?.state ?? "cool"
    let hvacAction = entity?.hvacAction ?? "idle"
    let target = entity?.target ?? 70
    let current = entity?.current ?? 70
    let unit = entity?.unit ?? "°"
    let footer = FrameCardMetrics.dialFooter(
      fanMode: entity?.fanMode, preset: entity?.preset, humidity: entity?.humidity)
    let plan = FrameCardMetrics.dialPlan(w: card.w, h: card.h, chips: chips, hasFooter: !footer.isEmpty)
    let arc = FrameCardMetrics.dialArc(target: target, unit: unit, state: state)
    let toneColor = state == "heat" ? Palette.orange : Palette.blue
    let diameter = max(80, floor(plan.diameter))

    VStack(spacing: 0) {
      Group {
        if plan.steps == .below {
          VStack(spacing: 16) {
            dialRing(
              diameter: diameter, arc: arc, state: state, action: hvacAction, target: target, current: current,
              unit: unit, toneColor: toneColor, gapSteps: false)
            stepPair
          }
        } else {
          HStack(spacing: 16) {
            if plan.steps == .sides { roundStep("minus") }
            dialRing(
              diameter: diameter, arc: arc, state: state, action: hvacAction, target: target,
              current: current, unit: unit, toneColor: toneColor, gapSteps: plan.steps == .gap)
            if plan.steps == .sides { roundStep("plus") }
          }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)

      HStack(spacing: 6) {
        let allowed = entity?.hvacModes
        ForEach(Self.modes.filter { allowed == nil || allowed?.contains($0.mode) == true }, id: \.mode) { item in
          let active = state == item.mode
          RoundedRectangle(cornerRadius: 10)
            .fill(active ? toneColor : Color.clear)
            .overlay {
              Image(systemName: item.symbol)
                .font(.system(size: 20))
                .foregroundStyle(active ? Palette.onAccent : Palette.dim)
            }
        }
      }
      .padding(4)
      .frame(height: 56)
      .background(Palette.panelDark, in: .rect(cornerRadius: 13))
      .padding(.top, 12)

      if plan.footer {
        HStack(spacing: 12) {
          ForEach(footer, id: \.self) { item in
            Text(item).font(.system(size: 15)).foregroundStyle(Palette.muted).lineLimit(1)
          }
        }
        .frame(height: 22)
        .padding(.top, 12)
      }
    }
  }

  private func dialRing(
    diameter: Double, arc: FrameDialArc, state: String, action: String?,
    target: Double, current: Double, unit: String, toneColor: Color, gapSteps: Bool
  ) -> some View {
    let height = diameter * 0.905
    let shown = state != "off"

    return ZStack {
      Canvas { context, size in
        let scale = size.width / 200
        let center = CGPoint(x: 100 * scale, y: 100 * scale)
        let radius = 80 * scale
        let style = StrokeStyle(lineWidth: 12 * scale, lineCap: .round)

        var track = Path()
        track.addArc(
          center: center, radius: radius, startAngle: .degrees(135), endAngle: .degrees(405), clockwise: false)
        context.stroke(track, with: .color(Palette.borderSubtle), style: style)

        let sweepAngle = 135 + arc.share * 270
        if arc.heat {
          var heatPath = Path()
          heatPath.addArc(
            center: center, radius: radius, startAngle: .degrees(135), endAngle: .degrees(sweepAngle), clockwise: false)
          context.stroke(heatPath, with: .color(Palette.orange), style: style)
        }
        if arc.cool {
          var coolPath = Path()
          coolPath.addArc(
            center: center, radius: radius, startAngle: .degrees(sweepAngle), endAngle: .degrees(405), clockwise: false)
          context.stroke(coolPath, with: .color(Palette.blue), style: style)
        }

        if shown {
          let rad = sweepAngle * .pi / 180
          let knob = CGPoint(x: center.x + radius * cos(rad), y: center.y + radius * sin(rad))
          let r = 8 * scale
          let circle = Path(ellipseIn: CGRect(x: knob.x - r, y: knob.y - r, width: r * 2, height: r * 2))
          context.fill(circle, with: .color(Palette.text))
          context.stroke(circle, with: .color(toneColor), lineWidth: 3 * scale)
        }
      }

      VStack(spacing: 4) {
        Text(FrameCardMetrics.climateAction(state: state, hvacAction: action))
          .font(.system(size: min(max(diameter * 0.075, 14), 22)))
          .foregroundStyle(Palette.muted)
        HStack(alignment: .top, spacing: 1) {
          Text(shown ? "\(Int(target.rounded()))" : "Off")
            .font(.system(size: diameter * 0.28, weight: .light))
            .foregroundStyle(Palette.text)
          if shown {
            Text(unit)
              .font(.system(size: min(max(diameter * 0.07, 14), 22)))
              .foregroundStyle(Palette.muted)
              .padding(.top, diameter * 0.03)
          }
        }
        Text("\(Int(current.rounded()))° now")
          .font(.system(size: min(max(diameter * 0.06, 13), 18)))
          .foregroundStyle(Palette.dim)
      }

      if gapSteps {
        stepPair.frame(maxHeight: .infinity, alignment: .bottom)
      }
    }
    .frame(width: diameter, height: height)
  }

  private var stepPair: some View {
    HStack(spacing: 16) {
      roundStep("minus")
      roundStep("plus")
    }
  }

  private func roundStep(_ symbol: String) -> some View {
    Circle()
      .strokeBorder(Palette.border, lineWidth: 1)
      .frame(width: 56, height: 56)
      .overlay { Image(systemName: symbol).font(.system(size: 22)).foregroundStyle(Palette.muted) }
  }
}

private func deviceStatusText(card: FrameCard, option: FrameEntityOption?, live: FrameLive) -> String {
  let domain = FrameEditor.entityDomain(card.entity ?? "")
  let entity = live.home?.entities.first { $0.id == card.entity }

  if domain == "light" {
    return (entity?.state ?? option?.state ?? "on") != "off" ? "On" : "Off"
  }

  if domain == "climate" {
    return FrameCardMetrics.climateStatusText(
      state: entity?.state ?? "cool", hvacAction: entity?.hvacAction ?? "idle", target: entity?.target ?? 70)
  }

  if let entity {
    return FrameCardMetrics.stateWords(
      kind: entity.kind, state: entity.state, unit: entity.unit, brightness: entity.brightness,
      mediaTitle: entity.mediaTitle, hvacAction: entity.hvacAction, target: entity.target)
  }

  if let option, let state = option.state {
    return FrameCardMetrics.stateWords(kind: option.kind, state: state, unit: option.unit)
  }

  return "Off"
}
