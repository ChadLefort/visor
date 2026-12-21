import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct FrameNightCard: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var moving: FrameNight?

  private static let dayMinutes = 24 * 60
  private static let stepMinutes = 15
  private static let hours = [0, 3, 6, 9, 12, 15, 18, 21, 24]

  var body: some View {
    let night = moving ?? view.night

    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 10) {
        Image(systemName: "moon").font(.system(size: 17)).foregroundStyle(Palette.muted)
        Text("Night")
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: 12)

        HStack(spacing: 10) {
          Text("From").font(.system(size: 13)).foregroundStyle(Palette.dim)
          DatePicker("Night starts", selection: startTime, displayedComponents: .hourAndMinute)
            .labelsHidden()
            .frame(width: 96)

          Text("until").font(.system(size: 13)).foregroundStyle(Palette.dim)
          DatePicker("Night ends", selection: endTime, displayedComponents: .hourAndMinute)
            .labelsHidden()
            .frame(width: 96)
        }
      }

      nightBand(night)

      Text(
        night.start == night.end
          ? "The same time twice means no night."
          : "From \(FrameFormatting.clockLabel(night.start)) until \(FrameFormatting.clockLabel(night.end)) the frame shows only a dim clock. Drag an end of the band or type the times."
      )
      .font(.system(size: 13))
      .foregroundStyle(Palette.muted)
      .fixedSize(horizontal: false, vertical: true)
    }
    .padding(.horizontal, 22)
    .padding(.vertical, 20)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
  }

  private func nightBand(_ night: FrameNight) -> some View {
    let start = FrameFormatting.clockMinutes(night.start)
    let end = FrameFormatting.clockMinutes(night.end)

    return TimelineView(.periodic(from: .now, by: 30)) { context in
      let parts = Calendar.current.dateComponents([.hour, .minute], from: context.date)
      let nowMinutes = (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
      let flipNow = nowMinutes > Self.dayMinutes / 2

      GeometryReader { proxy in
        let width = max(1, proxy.size.width)
        let xFor: (Int) -> CGFloat = { CGFloat($0) / CGFloat(Self.dayMinutes) * width }

        ZStack(alignment: .topLeading) {
          bandTrack(start: start, end: end, width: width)
            .offset(y: 18)

          Rectangle()
            .fill(Palette.yellow)
            .frame(width: 2, height: 68)
            .offset(x: xFor(nowMinutes), y: 6)

          Text("Now, \(FrameFormatting.clockLabel(Self.timeString(nowMinutes)))")
            .font(.system(size: 11.5))
            .foregroundStyle(Palette.yellow)
            .fixedSize()
            .frame(
              width: flipNow ? max(0, xFor(nowMinutes) - 6) : max(0, width - xFor(nowMinutes) - 6),
              alignment: flipNow ? .trailing : .leading
            )
            .offset(x: flipNow ? 0 : xFor(nowMinutes) + 6, y: 0)

          NightBandHandle(
            label: "Night starts",
            minutes: start,
            width: width,
            onMove: { minutes in moving = FrameNight(start: Self.timeString(minutes), end: night.end) },
            onCommit: { minutes in commit(FrameNight(start: Self.timeString(minutes), end: night.end)) }
          )
          .offset(x: xFor(start) - 7, y: 26)

          NightBandHandle(
            label: "Night ends",
            minutes: end,
            width: width,
            onMove: { minutes in moving = FrameNight(start: night.start, end: Self.timeString(minutes)) },
            onCommit: { minutes in commit(FrameNight(start: night.start, end: Self.timeString(minutes))) }
          )
          .offset(x: xFor(end) - 7, y: 26)

          HStack {
            ForEach(Self.hours, id: \.self) { hour in
              Text(Self.hourLabel(hour)).font(.mono(11)).foregroundStyle(Palette.dim)
              if hour != Self.hours.last { Spacer(minLength: 0) }
            }
          }
          .offset(y: 78)
        }
      }
      .frame(height: 94)
    }
  }

  private func bandTrack(start: Int, end: Int, width: CGFloat) -> some View {
    let xFor: (Int) -> CGFloat = { CGFloat($0) / CGFloat(Self.dayMinutes) * width }

    return ZStack(alignment: .leading) {
      RoundedRectangle(cornerRadius: 10)
        .fill(Palette.panelDark)
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Palette.borderSubtle))

      Text("Photos and the dashboard")
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)
        .padding(.leading, 14)
        .offset(x: xFor(end))

      ForEach(darkRanges(start: start, end: end), id: \.0) { from, to in
        let segW = max(0, xFor(to) - xFor(from))

        Rectangle()
          .fill(FrameColors.night)
          .frame(width: segW, height: 44)
          .overlay(alignment: .leading) {
            if to - from >= 180 {
              HStack(spacing: 8) {
                Image(systemName: "moon").font(.system(size: 13))
                Text("Dim clock").font(.system(size: 13))
              }
              .foregroundStyle(Palette.dim)
              .padding(.leading, 14)
            }
          }
          .offset(x: xFor(from))
      }
    }
    .frame(width: width, height: 44)
    .clipShape(.rect(cornerRadius: 10))
  }

  private func darkRanges(start: Int, end: Int) -> [(Int, Int)] {
    guard start != end else { return [] }
    return start < end ? [(start, end)] : [(start, Self.dayMinutes), (0, end)]
  }

  private func commit(_ next: FrameNight) {
    moving = nil
    guard next != view.night else { return }

    let done =
      next.start == view.night.start
      ? "Night now ends at \(FrameFormatting.clockLabel(next.end))."
      : "Night now starts at \(FrameFormatting.clockLabel(next.start))."
    model.change(FrameSettingsUpdate(night: next), done: done, app)
  }

  private var startTime: Binding<Date> {
    Binding(
      get: { Self.dateFor(view.night.start) },
      set: { date in commit(FrameNight(start: Self.clockString(date), end: view.night.end)) }
    )
  }

  private var endTime: Binding<Date> {
    Binding(
      get: { Self.dateFor(view.night.end) },
      set: { date in commit(FrameNight(start: view.night.start, end: Self.clockString(date))) }
    )
  }

  private static func timeString(_ minutes: Int) -> String {
    let wrapped = ((minutes % dayMinutes) + dayMinutes) % dayMinutes
    return String(format: "%02d:%02d", wrapped / 60, wrapped % 60)
  }

  private static func hourLabel(_ hour: Int) -> String {
    if hour == 0 || hour == 24 { return "12 AM" }
    if hour == 12 { return "12 PM" }
    return "\(hour % 12)"
  }

  private static func dateFor(_ clock: String) -> Date {
    let minutes = FrameFormatting.clockMinutes(clock)
    return Calendar.current.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: .now) ?? .now
  }

  private static func clockString(_ date: Date) -> String {
    let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
    return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
  }
}

private struct NightBandHandle: View {
  let label: String
  let minutes: Int
  let width: CGFloat
  let onMove: (Int) -> Void
  let onCommit: (Int) -> Void
  @State private var dragStartMinutes: Int?
  @State private var lastSnapped: Int?
  @Environment(VimFocus.self) private var vimFocus
  @FocusState private var focused: Bool

  private static let dayMinutes = 24 * 60
  private static let step = 15

  var body: some View {
    RoundedRectangle(cornerRadius: 7)
      .fill(Palette.accent)
      .frame(width: 14, height: 28)
      .contentShape(.rect.inset(by: -6))
      .pointerStyle(.columnResize)
      .gesture(
        DragGesture(minimumDistance: 0)
          .onChanged { drag in
            let base = dragStartMinutes ?? minutes
            if dragStartMinutes == nil { dragStartMinutes = base }
            let next = snapped(base: base, dx: drag.translation.width)
            if lastSnapped != next {
              if lastSnapped != nil { Haptics.alignment() }
              lastSnapped = next
            }
            onMove(next)
          }
          .onEnded { drag in
            let base = dragStartMinutes ?? minutes
            let next = snapped(base: base, dx: drag.translation.width)
            dragStartMinutes = nil
            lastSnapped = nil
            onCommit(next)
          }
      )
      .focusable()
      .focused($focused)
      .vimFocusRing(focused && vimFocus.showsRing, in: RoundedRectangle(cornerRadius: 7))
      .onKeyPress(.leftArrow) { stepBy(-Self.step) }
      .onKeyPress(.rightArrow) { stepBy(Self.step) }
      .accessibilityElement()
      .accessibilityLabel(label)
      .accessibilityValue(FrameFormatting.clockLabel(String(format: "%02d:%02d", minutes / 60, minutes % 60)))
      .accessibilityAdjustableAction { direction in
        _ = stepBy(direction == .increment ? Self.step : -Self.step)
      }
  }

  private func snapped(base: Int, dx: CGFloat) -> Int {
    let deltaMinutes = Int((dx / max(1, width) * CGFloat(Self.dayMinutes)).rounded())
    let raw = min(max(base + deltaMinutes, 0), Self.dayMinutes - Self.step)
    return (raw / Self.step) * Self.step
  }

  private func stepBy(_ delta: Int) -> KeyPress.Result {
    let next = min(max(minutes + delta, 0), Self.dayMinutes - Self.step)
    onCommit(next)
    return .handled
  }
}

struct FrameAppCard: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var pickingApk = false

  private static let apkType = UTType(filenameExtension: "apk") ?? .data

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      HStack(spacing: 10) {
        Image(systemName: "iphone").font(.system(size: 17)).foregroundStyle(Palette.muted)
        Text("Frame app")
          .font(.system(size: 17, weight: .semibold))
          .foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)
      }

      Text("Android installs it after one tap on the frame, or by itself when the app is device owner.")
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)

      HStack(spacing: 12) {
        Button {
          pickingApk = true
        } label: {
          Label(view.app == nil ? "Add the APK" : "Replace the APK", systemImage: "arrow.up.doc")
        }
        .buttonStyle(BoardButtonStyle())
        .disabled(model.uploadingApp)

        Text(model.uploadingApp ? "Reading the APK…" : heldText(view.app))
          .font(.mono(12))
          .foregroundStyle(Palette.dim)
          .lineLimit(1)
          .truncationMode(.tail)
      }

      if let uploadProblem = model.uploadProblem {
        Text(uploadProblem).font(.system(size: 12.5)).foregroundStyle(Palette.red)
      }

      if !view.devices.isEmpty {
        VStack(alignment: .leading, spacing: 12) {
          ForEach(view.devices) { device in
            FrameUpdateRow(device: device, frameApp: view.app, model: model)
          }
        }
      }
    }
    .padding(.horizontal, 22)
    .padding(.vertical, 20)
    .frame(maxWidth: .infinity, alignment: .leading)
    .boardCard()
    .fileImporter(isPresented: $pickingApk, allowedContentTypes: [Self.apkType]) { result in
      if case .success(let url) = result {
        Task { await model.uploadApp(url, app) }
      }
    }
  }

  private func heldText(_ frameApp: FrameApp?) -> String {
    guard let frameApp else { return "No APK yet" }

    let added = formatShortDay(frameApp.uploadedAt).map { " · added \($0)" } ?? ""
    return "\(frameApp.versionName) · build \(frameApp.versionCode) · signed \(frameApp.shortSigner)\(added)"
  }
}

private struct FrameUpdateRow: View {
  @Environment(AppModel.self) private var app
  let device: FrameDevice
  let frameApp: FrameApp?
  let model: FrameSettingsModel
  @State private var reinstall = false

  var body: some View {
    let same = frameApp != nil && device.build == frameApp?.versionCode
    let refusal = FrameFormatting.updateRefusal(device: device, app: frameApp, reinstall: same && reinstall)
    let matchingUpdate = device.update?.versionCode == frameApp?.versionCode ? device.update : nil
    let sending = model.updatingDeviceId == device.id

    HStack(spacing: 14) {
      VStack(alignment: .leading, spacing: 4) {
        Text(device.name).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.text)
        Text(runsText).font(.system(size: 13)).foregroundStyle(Palette.dim)
        Text(statusText(matchingUpdate, refusal: refusal))
          .font(.system(size: 13))
          .foregroundStyle(Palette.dim)

        if same {
          Toggle("Reinstall this version", isOn: $reinstall)
            .toggleStyle(.checkbox)
            .font(.system(size: 13))
            .padding(.top, 2)
        }

        if let problem = model.updateProblems[device.id] {
          Text(problem).font(.system(size: 12.5)).foregroundStyle(Palette.red)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      Button(sending ? "Sending…" : "Update \(device.name)") {
        Task { await model.sendUpdate(device, reinstall: same && reinstall, app) }
      }
      .buttonStyle(BoardButtonStyle())
      .disabled(refusal != nil || sending)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 14)
    .windowSurface(Palette.panelDark, in: .rect(cornerRadius: 12))
  }

  private var runsText: String {
    guard let build = device.build else {
      return "Runs \(device.app.map { "app \($0)" } ?? "an app") that doesn't say its build"
    }

    let signed = device.signer.map { " · signed \(FrameFormatting.shortFingerprint($0))" } ?? ""
    return "Runs \(device.app ?? "app") · build \(build)\(signed)"
  }

  private func statusText(_ update: FrameUpdateStatus?, refusal: String?) -> String {
    if let update {
      switch update.state {
      case "sent": return "Sent \(update.versionName). Waiting for the frame to fetch it."
      case "downloading": return "Downloading \(update.versionName)…"
      case "downloaded": return "Downloaded \(update.versionName) and checked it."
      case "waiting": return "Waiting for a tap on Install on the frame."
      case "installing": return "Installing \(update.versionName)…"
      case "blocked":
        return "Unknown sources is off on the frame. Turn it on where the frame shows, then send it again."
      case "failed":
        return "Couldn't install \(update.versionName): \(update.reason ?? "the frame didn't say why")."
      case "installed":
        let when = parseFrameISO(update.at).map { " \($0.formatted(date: .abbreviated, time: .shortened))" } ?? ""
        return "Updated to \(update.versionName)\(when)."
      default: break
      }
    }

    return refusal ?? "Ready to update to \(frameApp?.versionName ?? "the new version")."
  }
}
