import AppKit
import SwiftUI
import VisorKit

enum FrameColors {
  static let bezel = Color(red: 13 / 255, green: 15 / 255, blue: 18 / 255)
  static let night = Color.black
  static let mascot = Color(red: 154 / 255, green: 161 / 255, blue: 171 / 255)
  static let mascotRing = Color(red: 201 / 255, green: 206 / 255, blue: 214 / 255)
  static let skyText = Color(red: 244 / 255, green: 245 / 255, blue: 247 / 255)
  static let skyTextSoft = Color(red: 226 / 255, green: 229 / 255, blue: 234 / 255)
  static let camera = Color(red: 107 / 255, green: 97 / 255, blue: 85 / 255)
  static let cameraText = Color.white
  static let cameraBadge = Color(red: 27 / 255, green: 31 / 255, blue: 36 / 255, opacity: 0.7)
  static let warmWhite = Color(red: 1, green: 216 / 255, blue: 168 / 255)
  static let photo = Color(red: 125 / 255, green: 147 / 255, blue: 181 / 255)
  static let photoSubject = Color(red: 138 / 255, green: 116 / 255, blue: 97 / 255)
  static let photoFace = Color(red: 217 / 255, green: 179 / 255, blue: 140 / 255)
}

struct FrameStageTab: Identifiable, Equatable {
  let id: String
  let title: String
  let icon: String?
  let on: Bool
}

struct FramePhotoLook: Equatable {
  let active: Bool
  let opacity: Double
  let blur: Double

  static let none = FramePhotoLook(active: false, opacity: 1, blur: 0)
}

extension EnvironmentValues {
  @Entry var framePhotoLook = FramePhotoLook.none
}

struct FrameStageView<Content: View>: View {
  var photo: NSImage?
  var panelOpacity: Int?
  var panelBlur: Int?
  var tabs: [FrameStageTab]?
  var weather: FrameWeatherNow?
  var night = false
  var chips: [FrameRoomChip] = []
  var selectedArea: String?
  var onArea: ((String?) -> Void)?
  @ViewBuilder var content: () -> Content

  private static var stageWidth: CGFloat { CGFloat(FrameRules.server.grid.columns * FrameRules.server.grid.cell) }
  private static var stageHeight: CGFloat { CGFloat(FrameRules.server.grid.rows * FrameRules.server.grid.cell) }

  var body: some View {
    GeometryReader { proxy in
      let scale = max(
        0,
        min(
          (proxy.size.width - 12) / Self.stageWidth,
          (proxy.size.height - 12) / Self.stageHeight))
      let fittedW = Self.stageWidth * scale
      let fittedH = Self.stageHeight * scale

      ZStack {
        stageBody
          .frame(width: Self.stageWidth, height: Self.stageHeight, alignment: .topLeading)
          .scaleEffect(scale, anchor: .topLeading)
          .frame(width: fittedW, height: fittedH, alignment: .topLeading)
          .clipShape(.rect(cornerRadius: 8))
          .padding(6)
          .background(FrameColors.bezel, in: .rect(cornerRadius: 14))
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
  }

  @ViewBuilder
  private var stageBody: some View {
    let blur = Double(panelBlur ?? FrameRules.server.panel.blur.default)
    let opacity = Double(panelOpacity ?? FrameRules.server.panel.opacity.default) / 100
    let photoLook =
      photo != nil
      ? FramePhotoLook(active: true, opacity: opacity, blur: blur)
      : FramePhotoLook.none

    ZStack(alignment: .topLeading) {
      if night {
        FrameColors.night
        FrameNightClock()
          .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else {
        Palette.bg

        if let photo {
          Image(nsImage: photo)
            .resizable()
            .scaledToFill()
            .frame(width: Self.stageWidth, height: Self.stageHeight)
            .clipped()
        }

        if let tabs {
          FrameStageHeader(tabs: tabs, weather: weather)
        }

        content()
          .environment(\.framePhotoLook, photoLook)

        if !chips.isEmpty {
          FrameAreaChipsBar(rooms: chips, selected: selectedArea, onSelect: onArea)
            .padding(.top, 80)
            .padding(.horizontal, 16)
        }
      }
    }
    .clipped()
  }
}

private struct FrameNightClock: View {
  var body: some View {
    TimelineView(.periodic(from: .now, by: 15)) { context in
      Text(frameClockFace(context.date))
        .font(.system(size: 200, weight: .ultraLight))
        .foregroundStyle(Palette.dim)
    }
  }
}

private struct FrameStageHeader: View {
  let tabs: [FrameStageTab]
  let weather: FrameWeatherNow?

  var body: some View {
    TimelineView(.periodic(from: .now, by: 15)) { context in
      HStack(spacing: 15) {
        Circle()
          .fill(FrameColors.mascot)
          .overlay(Circle().strokeBorder(FrameColors.mascotRing, lineWidth: 13))
          .frame(width: 46, height: 46)

        Text(frameClockFace(context.date))
          .font(.system(size: 36, weight: .light))
          .foregroundStyle(Palette.text)

        VStack(alignment: .leading, spacing: 2) {
          Text(frameLongDay(context.date))
            .font(.system(size: 17))
            .foregroundStyle(Palette.muted)

          if let weather {
            let label = FrameCardMetrics.conditionSpec(weather.condition).label
            Text("\(Int(weather.temperature.rounded()))°, \(label)")
              .font(.system(size: 17))
              .foregroundStyle(Palette.muted)
          }
        }

        HStack(spacing: 4) {
          ForEach(tabs) { tab in
            HStack(spacing: 8) {
              if let icon = tab.icon {
                FrameIconView(name: icon, size: 18)
              }
              Text(tab.title)
                .font(.system(size: 19))
                .lineLimit(1)
            }
            .foregroundStyle(tab.on ? Palette.accent : Palette.muted)
            .padding(.horizontal, 15)
            .padding(.vertical, 8)
            .background {
              if tab.on {
                RoundedRectangle(cornerRadius: 10)
                  .strokeBorder(Palette.accent.opacity(0.45), lineWidth: 1)
              }
            }
          }
        }
        .padding(4)
        .background(Palette.panelDark, in: .rect(cornerRadius: 13))
        .overlay(RoundedRectangle(cornerRadius: 13).strokeBorder(Palette.borderSubtle, lineWidth: 1))
        .padding(.leading, 49)

        Spacer(minLength: 0)
      }
      .padding(.horizontal, 15)
      .frame(height: 80)
    }
    .accessibilityHidden(true)
  }
}

private struct FrameAreaChipsBar: View {
  let rooms: [FrameRoomChip]
  let selected: String?
  let onSelect: ((String?) -> Void)?

  var body: some View {
    HStack(spacing: 10) {
      chip(id: nil, name: "All", icon: nil)
      ForEach(rooms) { room in
        chip(id: room.id, name: room.name, icon: room.icon)
      }
      Spacer(minLength: 0)
    }
    .frame(height: 48)
  }

  @ViewBuilder
  private func chip(id: String?, name: String, icon: String?) -> some View {
    let active = selected == id

    let label = HStack(spacing: 8) {
      if let icon { FrameIconView(name: icon, size: 20) }
      Text(name).font(.system(size: 16, weight: .medium)).lineLimit(1)
    }
    .foregroundStyle(active ? Palette.accent : Palette.muted)
    .padding(.horizontal, 20)
    .frame(height: 48)
    .background(active ? Palette.panelLight : Color.clear, in: .capsule)
    .overlay(Capsule().strokeBorder(active ? Palette.accent.opacity(0.45) : Palette.border, lineWidth: 1))

    if let onSelect {
      Button {
        onSelect(id)
      } label: {
        label
      }
      .buttonStyle(.plain)
    } else {
      label
    }
  }
}

struct FrameScreenThumb: View {
  enum Kind { case photos, tab, night }

  let cards: [FrameCard]
  let header: Bool
  let kind: Kind
  var center = false
  var photo: NSImage?

  var body: some View {
    let offset = kind == .tab && center ? FrameEditor.centerOffset(cards, top: 1) : FrameOffset(x: 0, y: 0)
    let columns = CGFloat(FrameRules.server.grid.columns)
    let rows = CGFloat(FrameRules.server.grid.rows)

    GeometryReader { proxy in
      let w = proxy.size.width
      let h = proxy.size.height
      let innerW = max(0, w - 6)
      let innerH = max(0, h - 6)

      ZStack(alignment: .topLeading) {
        thumbBackground

        if kind == .night {
          TimelineView(.periodic(from: .now, by: 30)) { context in
            Text(frameClockFace(context.date))
              .font(.system(size: max(12, h * 0.24), weight: .ultraLight))
              .foregroundStyle(Palette.dim)
          }
          .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
          ZStack(alignment: .topLeading) {
            if header {
              RoundedRectangle(cornerRadius: 2)
                .fill(Palette.borderSubtle)
                .frame(width: max(0, innerW - 2), height: max(0, innerH / rows - 2))
                .offset(x: 1, y: 1)
            }

            ForEach(cards) { card in
              let x = (CGFloat(card.x) + offset.x) / columns * innerW
              let y = (CGFloat(card.y) + offset.y) / rows * innerH
              let cw = CGFloat(card.w) / columns * innerW
              let ch = CGFloat(card.h) / rows * innerH

              RoundedRectangle(cornerRadius: 2.5)
                .fill(boxColor(card))
                .frame(width: max(1, cw - 2), height: max(1, ch - 2))
                .offset(x: x + 1, y: y + 1)
            }
          }
          .padding(3)
        }
      }
      .clipShape(.rect(cornerRadius: 8))
      .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Palette.borderSubtle, lineWidth: 1))
    }
    .aspectRatio(16 / 10, contentMode: .fit)
    .accessibilityHidden(true)
  }

  @ViewBuilder
  private var thumbBackground: some View {
    switch kind {
    case .night:
      FrameColors.night
    case .photos:
      if let photo {
        Image(nsImage: photo).resizable().scaledToFill()
      } else {
        FrameColors.photo
      }
    case .tab:
      Palette.panelDark
    }
  }

  private func boxColor(_ card: FrameCard) -> Color {
    if kind == .photos { return Palette.bg.opacity(0.75) }
    if card.kind == "camera" { return FrameColors.camera }

    let domain = FrameEditor.entityDomain(card.entity ?? "")
    if domain == "climate" { return Palette.blue.opacity(0.35) }
    if domain == "light" { return Palette.yellow.opacity(0.35) }
    return Palette.border
  }
}

func frameClockFace(_ date: Date) -> String {
  let formatter = DateFormatter()
  formatter.locale = Locale(identifier: "en_US_POSIX")
  formatter.dateFormat = "h:mm"
  return formatter.string(from: date)
}

func frameLongDay(_ date: Date) -> String {
  let formatter = DateFormatter()
  formatter.locale = Locale(identifier: "en_US")
  formatter.dateFormat = "EEEE, MMMM d"
  return formatter.string(from: date)
}

func frameRowTime(_ iso: String) -> String {
  let withFraction = ISO8601DateFormatter()
  withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  let date = withFraction.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
  guard let date else { return "" }

  let formatter = DateFormatter()
  formatter.locale = Locale(identifier: "en_US")
  formatter.dateFormat = "h:mm a"
  return formatter.string(from: date)
}
