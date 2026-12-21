import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct FrameNightSection: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView

  private static let dayMinutes = 24 * 60
  private static let hours = [0, 3, 6, 9, 12, 15, 18, 21, 24]

  var body: some View {
    let night = view.night

    Section {
      LabeledContent("Night hours") {
        HStack(spacing: Space.sm) {
          Text("From").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
          DatePicker("Night starts", selection: startTime, displayedComponents: .hourAndMinute)
            .labelsHidden()
            .frame(width: 96)

          Text("until").font(.system(size: 12.5)).foregroundStyle(Palette.dim)
          DatePicker("Night ends", selection: endTime, displayedComponents: .hourAndMinute)
            .labelsHidden()
            .frame(width: 96)
        }
      }

      VStack(alignment: .leading, spacing: Space.sm) {
        nightBand(night)

        Text(
          night.start == night.end
            ? "The same time twice means no night."
            : "From \(FrameFormatting.clockLabel(night.start)) until \(FrameFormatting.clockLabel(night.end)) the frame shows only a dim clock."
        )
        .font(.system(size: 12.5))
        .foregroundStyle(Palette.dim)
      }
      .padding(.vertical, Space.xs)
    } header: {
      HStack(spacing: Space.xs) {
        Image(systemName: "moon").font(.system(size: 15)).foregroundStyle(Palette.muted)
        Text("Night")
      }
    }
  }

  private func nightBand(_ night: FrameNight) -> some View {
    let start = FrameFormatting.clockMinutes(night.start)
    let end = FrameFormatting.clockMinutes(night.end)
    let nowComponents = Calendar.current.dateComponents([.hour, .minute], from: .now)
    let nowMinutes = (nowComponents.hour ?? 0) * 60 + (nowComponents.minute ?? 0)

    return VStack(spacing: Space.xs) {
      GeometryReader { proxy in
        let width = proxy.size.width
        let xFor: (Int) -> CGFloat = { CGFloat($0) / CGFloat(Self.dayMinutes) * width }

        ZStack(alignment: .leading) {
          RoundedRectangle(cornerRadius: 8)
            .fill(Palette.text.opacity(0.06))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(CardLook.hairline))

          ForEach(darkRanges(start: start, end: end), id: \.0) { from, to in
            let segWidth = max(0, xFor(to) - xFor(from))

            Rectangle()
              .fill(Palette.bg.opacity(0.85))
              .frame(width: segWidth)
              .overlay(alignment: .leading) {
                if to - from >= 180 {
                  Label("Dim clock", systemImage: "moon")
                    .font(.system(size: 11.5))
                    .foregroundStyle(Palette.muted)
                    .padding(.leading, Space.sm)
                }
              }
              .offset(x: xFor(from))
          }

          Rectangle()
            .fill(Palette.yellow)
            .frame(width: 2)
            .offset(x: xFor(nowMinutes))
        }
        .clipShape(.rect(cornerRadius: 8))
      }
      .frame(height: 36)

      HStack {
        ForEach(Self.hours, id: \.self) { hour in
          Text(hourLabel(hour)).font(.mono(10.5)).foregroundStyle(Palette.dim)
          if hour != Self.hours.last { Spacer(minLength: 0) }
        }
      }
    }
  }

  private func darkRanges(start: Int, end: Int) -> [(Int, Int)] {
    guard start != end else { return [] }

    return start < end ? [(start, end)] : [(start, Self.dayMinutes), (0, end)]
  }

  private func hourLabel(_ hour: Int) -> String {
    if hour == 0 || hour == 24 { return "12 AM" }
    if hour == 12 { return "12 PM" }
    return "\(hour % 12)"
  }

  private var startTime: Binding<Date> {
    Binding(
      get: { dateFor(view.night.start) },
      set: { date in
        let next = clockString(date)
        guard next != view.night.start else { return }

        Task {
          await model.change(
            FrameSettingsUpdate(night: FrameNight(start: next, end: view.night.end)),
            done: "Night now starts at \(FrameFormatting.clockLabel(next)).", app)
        }
      }
    )
  }

  private var endTime: Binding<Date> {
    Binding(
      get: { dateFor(view.night.end) },
      set: { date in
        let next = clockString(date)
        guard next != view.night.end else { return }

        Task {
          await model.change(
            FrameSettingsUpdate(night: FrameNight(start: view.night.start, end: next)),
            done: "Night now ends at \(FrameFormatting.clockLabel(next)).", app)
        }
      }
    )
  }

  private func dateFor(_ clock: String) -> Date {
    let minutes = FrameFormatting.clockMinutes(clock)
    return Calendar.current.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: .now) ?? .now
  }

  private func clockString(_ date: Date) -> String {
    let parts = Calendar.current.dateComponents([.hour, .minute], from: date)
    return String(format: "%02d:%02d", parts.hour ?? 0, parts.minute ?? 0)
  }
}

struct FrameAppSection: View {
  @Environment(AppModel.self) private var app
  let model: FrameSettingsModel
  let view: FrameSettingsView
  @State private var pickingApk = false

  private static let apkType = UTType(filenameExtension: "apk") ?? .data

  var body: some View {
    Section {
      VStack(alignment: .leading, spacing: Space.sm) {
        Text("Android installs it after one tap on the frame, or by itself when the app is device owner.")
          .font(.system(size: 13))
          .foregroundStyle(Palette.muted)

        HStack(spacing: Space.md) {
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
      }
      .padding(.vertical, Space.xs)

      ForEach(view.devices) { device in
        FrameUpdateRow(device: device, frameApp: view.app, model: model)
      }
    } header: {
      HStack(spacing: Space.xs) {
        Image(systemName: "iphone").font(.system(size: 15)).foregroundStyle(Palette.muted)
        Text("Frame app")
      }
    }
    .settingsSpan()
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

    HStack(spacing: Space.md) {
      VStack(alignment: .leading, spacing: 3) {
        Text(device.name).font(.system(size: 14.5, weight: .medium)).foregroundStyle(Palette.text)
        Text(runsText).font(.mono(11.5)).foregroundStyle(Palette.dim)
        Text(statusText(matchingUpdate, refusal: refusal))
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)

        if same {
          Toggle("Reinstall this version", isOn: $reinstall)
            .toggleStyle(.checkbox)
            .font(.system(size: 12.5))
            .padding(.top, 2)
        }
      }

      Spacer(minLength: Space.md)

      Button(sending ? "Sending…" : "Update \(device.name)") {
        Task { await model.sendUpdate(device, reinstall: same && reinstall, app) }
      }
      .buttonStyle(BoardButtonStyle())
      .disabled(refusal != nil || sending)
    }
    .padding(.vertical, Space.xxs)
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
        return "Updated to \(update.versionName)."
      default: break
      }
    }

    return refusal ?? "Ready to update to \(frameApp?.versionName ?? "the new version")."
  }
}
