import SwiftUI
import VisorKit

struct FrameCardFaceView: View {
  let card: FrameCard
  let name: String
  var option: FrameEntityOption?
  let live: FrameLive
  var chips = false
  @Environment(\.framePhotoLook) private var photoLook

  var body: some View {
    let look = FrameCardMetrics.cardLook(card)

    cardSurface(look: look) {
      content(for: look)
    }
    .accessibilityHidden(true)
  }

  @ViewBuilder
  private func cardSurface<Inner: View>(look: FrameCardLook, @ViewBuilder inner: () -> Inner) -> some View {
    let isSky = look == .weatherCondition || look == .weatherDetails
    let fill = photoLook.active ? Palette.bg.opacity(photoLook.opacity) : Palette.panel
    let border = photoLook.active || isSky ? Color.clear : Palette.borderSubtle

    ZStack(alignment: .topLeading) {
      if photoLook.active && photoLook.blur > 0 {
        Rectangle().fill(.ultraThinMaterial)
      }

      inner()
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(fill)
    .clipShape(.rect(cornerRadius: 17))
    .overlay(RoundedRectangle(cornerRadius: 17).strokeBorder(border, lineWidth: 1))
  }

  @ViewBuilder
  private func content(for look: FrameCardLook) -> some View {
    switch look {
    case .lightBar:
      FrameLightFace(card: card, name: name, option: option, live: live, bar: true)
    case .lightSlider:
      if isDimmableLight {
        FrameLightFace(card: card, name: name, option: option, live: live, bar: false)
      } else {
        FrameEntityTileFace(card: card, name: name, option: option, live: live)
      }
    case .sensorValue, .sensorGraph:
      FrameSensorFace(card: card, name: name, option: option, live: live, showGraph: card.w >= 5)
    case .climateNumber, .device:
      FrameEntityTileFace(card: card, name: name, option: option, live: live)
    case .climateDial:
      VStack(alignment: .leading, spacing: 0) {
        FrameCardHeaderRow(card: card, name: name, option: option)
        FrameClimateDialFace(card: card, live: live, chips: chips)
      }
      .padding(.top, 14)
      .padding(.horizontal, 18)
      .padding(.bottom, 12)
    case .cameraEvent, .cameraVideo:
      VStack(alignment: .leading, spacing: 12) {
        FrameCardHeaderRow(card: card, name: name, option: option)
        if look == .cameraVideo {
          cameraLiveFace
        } else {
          Text("Motion, 2 min ago")
            .font(.system(size: 16))
            .foregroundStyle(Palette.muted)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
      }
      .padding(.top, 14)
      .padding(.horizontal, 18)
      .padding(.bottom, 12)
    case .weatherCondition, .weatherDetails:
      weatherSkyFace(details: look == .weatherDetails)
    default:
      standardCard(look: look)
    }
  }

  private var isDimmableLight: Bool {
    guard let entity = live.home?.entities.first(where: { $0.id == card.entity }) else { return true }

    return FrameCardMetrics.dimmable(entity)
  }

  private func standardCard(look: FrameCardLook) -> some View {
    let condition = live.weather?.now?.condition

    return VStack(alignment: .leading, spacing: 4) {
      HStack(spacing: 10) {
        FrameCardIconView(
          kind: card.kind, customIcon: card.icon, entityKind: option?.kind, condition: condition, size: 20
        )
        .foregroundStyle(Palette.muted)
        Text(name)
          .font(.system(size: 21, weight: .medium))
          .foregroundStyle(Palette.text)
          .lineLimit(1)
      }

      standardBody(look: look)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: look == .list ? .topLeading : .leading)
    }
    .padding(.vertical, 15)
    .padding(.horizontal, 19)
  }

  @ViewBuilder
  private func standardBody(look: FrameCardLook) -> some View {
    switch look {
    case .clock:
      TimelineView(.periodic(from: .now, by: 15)) { context in
        Text(frameClockFace(context.date))
          .font(.system(size: 96, weight: .light))
          .foregroundStyle(Palette.text)
      }
    case .weatherTemp:
      Text(degrees(live.weather?.now?.temperature, fallback: 74))
        .font(.system(size: 56, weight: .light))
        .foregroundStyle(Palette.text)
    case .hourly:
      hourlyFace
    case .daily:
      dailyFace
    case .calendar:
      calendarFace
    case .serverMeters, .serverDetails:
      serverMetersFace
    case .climateRow:
      climateRowFace
    case .list:
      if card.kind == "containers" {
        busiestContainersFace
      } else {
        listRowsFace(kind: card.kind)
      }
    default:
      EmptyView()
    }
  }

  private var cameraLiveFace: some View {
    ZStack {
      RoundedRectangle(cornerRadius: 11).fill(FrameColors.camera)

      Image(systemName: "play.fill")
        .font(.system(size: 38))
        .foregroundStyle(FrameColors.cameraText)

      HStack(spacing: 8) {
        Circle().fill(Palette.red).frame(width: 10, height: 10)
        Text("Live").font(.system(size: 17)).foregroundStyle(FrameColors.cameraText)
      }
      .padding(.horizontal, 11)
      .padding(.vertical, 2)
      .background(FrameColors.cameraBadge, in: .capsule)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .padding(11)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func weatherSkyFace(details: Bool) -> some View {
    let forecast = live.weather
    let now = forecast?.now
    let today = forecast?.daily.first
    let condition = now?.condition ?? "sunny"
    let label = FrameCardMetrics.conditionSpec(condition).label
    let look = FrameCardMetrics.nowLook(w: card.w, h: card.h, chips: chips)
    let night = FrameCardMetrics.sunDown(sunrise: forecast?.sunrise, sunset: forecast?.sunset)
    let box = FrameCardMetrics.cardBox(w: card.w, h: card.h, chips: chips)
    let textWidth = look.pad + max(1.65 * look.temperature, 11 * Double(label.count)) + 16
    let artW = max(0, min(look.sky * (296.0 / 200.0), (box.width - textWidth) / (1 - 86.0 / 296.0)))

    return VStack(alignment: .leading, spacing: 0) {
      ZStack(alignment: .topLeading) {
        FrameWeatherBackdropView(condition: condition, night: night, artWidth: artW)

        VStack(alignment: .leading, spacing: 6) {
          Text(degrees(now?.temperature, fallback: 74))
            .font(.system(size: look.temperature, weight: .light))
            .foregroundStyle(FrameColors.skyText)
          Text(label)
            .font(.system(size: 20))
            .foregroundStyle(FrameColors.skyTextSoft)
        }
        .padding(look.pad)
      }
      .frame(maxWidth: .infinity)
      .frame(height: details ? look.sky : nil)
      .clipped()

      Text(
        "Feels like \(degrees(now?.apparent ?? now?.temperature, fallback: 72)). High \(degrees(now?.high ?? today?.high, fallback: 78)), low \(degrees(now?.low ?? today?.low, fallback: 61))."
      )
      .font(.system(size: 18))
      .foregroundStyle(Palette.muted)
      .padding(look.pad)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private var hourlyFace: some View {
    let hours = Array(
      (live.weather?.hourly ?? []).prefix(FrameCardMetrics.hoursShown(w: card.w, h: card.h, chips: chips)))

    return HStack(spacing: 0) {
      ForEach(hours) { hour in
        VStack(spacing: 8) {
          Text(frameRowTime(hour.at).replacingOccurrences(of: ":00", with: ""))
            .font(.system(size: 16))
            .foregroundStyle(Palette.muted)
          FrameWeatherIconView(condition: hour.condition, size: 30)
          Text(degrees(hour.temperature, fallback: 0))
            .font(.system(size: 22))
            .foregroundStyle(Palette.text)
        }
        .frame(maxWidth: .infinity)
      }
    }
  }

  private var dailyFace: some View {
    let count = min(7, FrameCardMetrics.listRows(card.h))
    let days = Array((live.weather?.daily ?? []).prefix(count))

    return VStack(spacing: 0) {
      ForEach(Array(days.enumerated()), id: \.element.id) { index, day in
        HStack(spacing: 12) {
          FrameWeatherIconView(condition: day.condition, size: 24)
          Text(String(day.date.dropFirst(5)))
            .font(.system(size: 19))
            .foregroundStyle(Palette.text)
          Spacer(minLength: 8)
          Text("\(degrees(day.high, fallback: 0)) / \(degrees(day.low, fallback: 0))")
            .font(.system(size: 16))
            .foregroundStyle(Palette.dim)
        }
        .frame(height: 56)
        .overlay(alignment: .bottom) {
          if index < days.count - 1 { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
        }
      }
      Spacer(minLength: 0)
    }
  }

  private var climateRowFace: some View {
    let target = live.home?.entities.first { $0.id == card.entity }?.target

    return HStack(spacing: 32) {
      roundStepButton(systemName: "minus")
      Text(degrees(target, fallback: 70))
        .font(.system(size: 64, weight: .light))
        .foregroundStyle(Palette.text)
      roundStepButton(systemName: "plus")
    }
    .frame(maxWidth: .infinity)
  }

  private func roundStepButton(systemName: String) -> some View {
    Circle()
      .strokeBorder(Palette.border, lineWidth: 1)
      .frame(width: 56, height: 56)
      .overlay {
        Image(systemName: systemName).font(.system(size: 22)).foregroundStyle(Palette.muted)
      }
  }

  private var serverMetersFace: some View {
    let system = live.servers?.systems.first { $0.id == card.system }
    let meters: [(String, Double)] = [
      ("CPU", system?.cpu ?? 34),
      ("Memory", system?.memoryPercent ?? 72),
      ("Disk", system?.diskPercent ?? 81),
    ]

    return VStack(spacing: 10) {
      ForEach(meters, id: \.0) { label, percent in
        let clamped = min(max(percent, 0), 100)
        let toneColor: Color =
          switch ServerText.tone(clamped) {
          case .danger: Palette.red
          case .warning: Palette.yellow
          case .normal: Palette.blue
          }

        HStack(spacing: 14) {
          Text(label).font(.system(size: 19)).foregroundStyle(Palette.muted).frame(width: 84, alignment: .leading)

          GeometryReader { proxy in
            ZStack(alignment: .leading) {
              Capsule().fill(Palette.borderSubtle)
              Capsule().fill(toneColor).frame(width: proxy.size.width * clamped / 100)
            }
          }
          .frame(height: 10)

          Text("\(Int(clamped.rounded()))%")
            .font(.system(size: 19, weight: .medium))
            .foregroundStyle(Palette.text)
            .frame(width: 64, alignment: .trailing)
        }
      }
    }
  }

  private var busiestContainersFace: some View {
    let count = FrameCardMetrics.busyRows(w: card.w, h: card.h, chips: chips)
    let containers = Array((live.servers?.containers ?? []).prefix(count))

    return VStack(spacing: 0) {
      ForEach(Array(containers.enumerated()), id: \.element.id) { index, container in
        HStack(spacing: 12) {
          Text(container.name).font(.system(size: 19)).foregroundStyle(Palette.text).lineLimit(1)
          Spacer(minLength: 8)
          Text("\(Int(container.cpu.rounded()))%").font(.system(size: 16)).foregroundStyle(Palette.dim)
        }
        .frame(height: 56)
        .overlay(alignment: .bottom) {
          if index < containers.count - 1 { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
        }
      }
      Spacer(minLength: 0)
    }
  }

  private struct ListRowItem: Identifiable {
    let id: String
    let text: String
    let meta: String
    let warn: Bool
  }

  private func listRowsFace(kind: String) -> some View {
    let count = FrameCardMetrics.listRows(card.h)
    let rows = listItems(kind: kind)

    return VStack(alignment: .leading, spacing: 0) {
      if rows.isEmpty {
        let widths: [CGFloat] = [0.88, 0.72, 0.80, 0.64, 0.76, 0.58, 0.84, 0.68, 0.74, 0.62, 0.86, 0.70]
        ForEach(Array(widths.prefix(count).enumerated()), id: \.offset) { _, share in
          GeometryReader { proxy in
            Capsule()
              .fill(Palette.borderSubtle)
              .frame(width: proxy.size.width * share, height: 12)
              .padding(.vertical, 22)
          }
          .frame(height: 56)
        }
      } else {
        let visible = Array(rows.prefix(count))
        ForEach(Array(visible.enumerated()), id: \.element.id) { index, item in
          HStack(spacing: 12) {
            Text(item.text).font(.system(size: 19)).foregroundStyle(Palette.text).lineLimit(1)
            Spacer(minLength: 8)
            Text(item.meta)
              .font(.system(size: 16))
              .foregroundStyle(item.warn ? Palette.yellow : Palette.dim)
              .lineLimit(1)
          }
          .frame(height: 56)
          .overlay(alignment: .bottom) {
            if index < visible.count - 1 { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
          }
        }
      }
      Spacer(minLength: 0)
    }
  }

  private func listItems(kind: String) -> [ListRowItem] {
    guard let today = live.today else { return [] }

    switch kind {
    case "needs":
      return today.needs.map { need in
        ListRowItem(id: need.id, text: need.title, meta: need.ref ?? FrameCardMetrics.humanize(need.kind), warn: false)
      }
    case "events":
      return today.events.map { event in
        ListRowItem(
          id: event.id, text: event.title, meta: event.allDay ? "All day" : frameRowTime(event.start), warn: false)
      }
    case "working":
      return today.working.map { work in
        ListRowItem(id: work.id, text: work.title, meta: work.stage ?? "Next", warn: false)
      }
    case "todos":
      return today.todos.map { todo in
        ListRowItem(
          id: todo.id, text: todo.title,
          meta: FrameCardMetrics.dueLabel(due: todo.due, overdue: todo.overdue) ?? "",
          warn: todo.overdue)
      }
    default:
      return []
    }
  }

  private var calendarFace: some View {
    FrameCalendarMonthFace(wide: card.w >= 10) {
      listRowsFace(kind: "events")
    }
  }

  private func degrees(_ value: Double?, fallback: Double) -> String {
    "\(Int((value ?? fallback).rounded()))°"
  }
}

private struct FrameCalendarMonthFace<Events: View>: View {
  let wide: Bool
  @ViewBuilder let events: () -> Events

  private let days = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]

  var body: some View {
    HStack(spacing: 16) {
      VStack(spacing: 0) {
        HStack(spacing: 0) {
          ForEach(days, id: \.self) { day in
            Text(day)
              .font(.system(size: 12, weight: .semibold))
              .foregroundStyle(Palette.dim)
              .frame(maxWidth: .infinity, alignment: .leading)
              .padding(.horizontal, 8)
              .padding(.vertical, 6)
          }
        }

        ForEach(0..<5, id: \.self) { week in
          HStack(spacing: 0) {
            ForEach(0..<7, id: \.self) { col in
              dayCell(week: week, col: col)
            }
          }
        }
      }
      .clipShape(.rect(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Palette.borderSubtle, lineWidth: 1))

      if wide {
        events().frame(width: 240)
      }
    }
    .padding(.top, 8)
  }

  private func dayCell(week: Int, col: Int) -> some View {
    let num = week * 7 + col + 1
    let isToday = num == 11

    return VStack(alignment: .leading, spacing: 4) {
      Text(num <= 31 ? "\(num)" : "")
        .font(.system(size: 12, weight: isToday ? .bold : .regular))
        .foregroundStyle(isToday ? Palette.accent : Palette.muted)

      if [4, 11, 17, 24].contains(num) {
        RoundedRectangle(cornerRadius: 3).fill(Palette.blue.opacity(0.28)).frame(height: 10)
      }
      if isToday {
        RoundedRectangle(cornerRadius: 3).fill(Palette.orange.opacity(0.28))
          .frame(height: 10).padding(.trailing, 18)
      }
      Spacer(minLength: 0)
    }
    .padding(6)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .background(isToday ? Palette.accentSoft : Color.clear)
    .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
    .overlay(alignment: .trailing) {
      if col < 6 { Rectangle().fill(Palette.borderSubtle).frame(width: 1) }
    }
  }
}
