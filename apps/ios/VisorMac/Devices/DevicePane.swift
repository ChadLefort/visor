import AppKit
import SwiftUI
import UniformTypeIdentifiers
import VisorKit

struct DevicePane: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let model: DevicePaneModel
  let pane: PaneID
  @State private var devices = Resource<DeviceList>()
  @AppStorage(AccountDefaults.key("devicePane.device")) private var remembered = ""
  @State private var problem: String?

  private var chosenBinding: Binding<String> {
    Binding(
      get: { model.deviceId ?? remembered },
      set: {
        model.deviceId = $0.isEmpty ? nil : $0
        remembered = $0
      })
  }

  var body: some View {
    let list = devices.value
    let device = list.flatMap { Self.pick($0.devices, model.deviceId ?? remembered) }

    VStack(spacing: 0) {
      if let conversation = model.conversation {
        LinkedConversationBanner(conversation: conversation, pane: pane, kind: "device")
      }

      DeviceToolbar(list: list, device: device, chosen: chosenBinding, report: report)

      Divider().overlay(Palette.borderSubtle)

      DeviceStage(devices: devices, device: device, chosen: chosenBinding, report: report, retry: load)
        .id(device?.id)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .padding(Space.xl)

      if let problem {
        Label(problem, systemImage: "exclamationmark.triangle.fill")
          .font(.system(size: 12))
          .foregroundStyle(Palette.red)
          .lineLimit(2)
          .padding(.horizontal, Space.lg)
          .padding(.bottom, Space.md)
          .transition(.opacity)
      }
    }
    .background(Palette.panel)
    .animation(DeskMotion.enter, value: problem)
    .onChange(of: device?.id, initial: true) {
      problem = nil
      model.deviceName = device?.name
    }
    .task(id: app.client?.server.origin) {
      while !Task.isCancelled {
        await load()

        do { try await Task.sleep(for: .seconds(10)) } catch { return }

        await window.seen()
      }
    }
  }

  private func load() async {
    guard let client = app.client else { return }

    await devices.load(client) { try await $0.devices() }
  }

  private func report(_ message: String?) { problem = message }

  private static func pick(_ devices: [Device], _ remembered: String) -> Device? {
    devices.first { $0.id == remembered } ?? devices.first(where: \.booted) ?? devices.first
  }
}

private struct DeviceToolbar: View {
  @Environment(AppModel.self) private var app
  let list: DeviceList?
  let device: Device?
  @Binding var chosen: String
  let report: (String?) -> Void
  @State private var stopping = false

  var body: some View {
    HStack(spacing: Space.md) {
      if let list, let device {
        DevicePicker(list: list, device: device, chosen: $chosen)
      } else {
        Text("Device").font(.system(size: 13, weight: .semibold)).foregroundStyle(Palette.text)
      }

      Spacer(minLength: Space.xs)

      if let device, device.booted {
        HStack(spacing: Space.xs) {
          tools(device)
        }
      }
    }
    .padding(.horizontal, Space.lg)
    .frame(height: 56)
  }

  @ViewBuilder
  private func tools(_ device: Device) -> some View {
    tool("Home", "house") { send(device, .button(.home)) }

    if device.platform == .ios {
      tool("Rotate", "rotate.right") { send(device, .rotate) }
    }

    tool("Save a screenshot", "camera") { Task { await screenshot(device) } }

    tool("Shut down", "power") { Task { await shutDown(device) } }
      .disabled(stopping)
  }

  private func tool(_ label: String, _ symbol: String, action: @escaping () -> Void) -> some View {
    Button(label, systemImage: symbol, action: action)
      .buttonStyle(ToolbarButtonStyle(iconOnly: true))
      .hint(label)
  }

  private func send(_ device: Device, _ input: DeviceInput) {
    guard let client = app.client else { return }

    Task {
      do {
        try await client.sendDeviceInput(device.id, [input])
        report(nil)
      } catch {
        report("Couldn't send that to \(device.name). \(error.localizedDescription)")
      }
    }
  }

  private func shutDown(_ device: Device) async {
    guard let client = app.client else { return }

    stopping = true
    defer { stopping = false }

    do {
      try await client.shutDownDevice(device.id)
    } catch {
      report("\(device.name) didn't shut down. \(error.localizedDescription)")
    }
  }

  private func screenshot(_ device: Device) async {
    guard let client = app.client else { return }

    do {
      let png = try await client.deviceScreenshot(device.id)
      let panel = NSSavePanel()

      panel.nameFieldStringValue = "\(device.name).png"
      panel.allowedContentTypes = [.png]

      guard await panel.begin() == .OK, let url = panel.url else { return }

      try png.write(to: url)
    } catch {
      report("Couldn't save a screenshot of \(device.name). \(error.localizedDescription)")
    }
  }
}

private struct DeviceStage: View {
  @Environment(AppModel.self) private var app
  let devices: Resource<DeviceList>
  let device: Device?
  @Binding var chosen: String
  let report: (String?) -> Void
  let retry: () async -> Void
  @State private var booting = false
  @State private var bootFailure: String?
  @AppStorage(AccountDefaults.key("devicePane.shapes")) private var shapes = Data()

  var body: some View {
    DeviceShell(shape: shape) {
      if let device, device.booted, let client = app.client {
        DeviceScreen(device: device, client: client, report: report) { size in
          guard size.width > 0, size.height > 0 else { return }

          var known = savedShapes
          known[device.id] = size.width / size.height
          shapes = (try? JSONEncoder().encode(known)) ?? shapes
        }
      } else if let device {
        offPrompt(device)
      } else if devices.value != nil {
        DeviceMessage(symbol: "iphone", title: "No devices", detail: devices.value?.missing)
      } else if let failure = devices.problem {
        DeviceMessage(symbol: "exclamationmark.circle", title: "Can't list devices", detail: failure, danger: true) {
          Button("Try again") { Task { await retry() } }
        }
      } else {
        DeviceMessage(title: "Finding devices…", working: true)
      }
    }
  }

  @ViewBuilder
  private func offPrompt(_ device: Device) -> some View {
    if booting {
      DeviceMessage(title: "Booting \(device.name)…", working: true)
    } else if let bootFailure {
      DeviceMessage(
        symbol: "exclamationmark.circle", title: "\(device.name) didn't boot", detail: bootFailure, danger: true
      ) {
        Button("Try again") { boot(device) }.buttonStyle(BoardButtonStyle(prominent: true))
      }
    } else {
      DeviceMessage(symbol: "power", title: "\(device.name) is off", detail: device.version) {
        Button("Boot") { boot(device) }.buttonStyle(BoardButtonStyle(prominent: true, height: 40))
      }
    }
  }

  private func boot(_ device: Device) {
    guard let client = app.client else { return }

    booting = true
    bootFailure = nil

    Task {
      do {
        let id = try await client.bootDevice(device.id)

        chosen = id
        await retry()
      } catch {
        bootFailure = error.localizedDescription
      }

      booting = false
    }
  }

  private var savedShapes: [String: Double] { (try? JSONDecoder().decode([String: Double].self, from: shapes)) ?? [:] }

  private var shape: CGFloat {
    guard let device else { return 1206 / 2622 }

    return savedShapes[device.id] ?? (device.platform == .ios ? 1206 / 2622 : 1080 / 2400)
  }
}

private struct DeviceShell<Content: View>: View {
  let shape: CGFloat
  @ViewBuilder let content: Content

  var body: some View {
    GeometryReader { proxy in
      let bezel: CGFloat = 10
      let height = min(proxy.size.height, (proxy.size.width - bezel * 2) / shape + bezel * 2)
      let width = (height - bezel * 2) * shape + bezel * 2
      let radius = width * 0.14

      content
        .frame(width: max(width - bezel * 2, 0), height: max(height - bezel * 2, 0))
        .background(Palette.bg)
        .clipShape(.rect(cornerRadius: max(radius - bezel, 0)))
        .padding(bezel)
        .background(.black, in: .rect(cornerRadius: radius))
        .overlay { RoundedRectangle(cornerRadius: radius).strokeBorder(Palette.border, lineWidth: 1) }.frame(
          width: proxy.size.width, height: proxy.size.height)
    }
  }
}

struct DeviceMessage<Action: View>: View {
  var symbol: String?
  let title: String
  var detail: String?
  var danger = false
  var working = false
  @ViewBuilder var action: Action

  var body: some View {
    VStack(spacing: Space.sm) {
      if working {
        LoadingRing()
      } else if let symbol {
        Image(systemName: symbol).font(.system(size: 26, weight: .regular))
          .foregroundStyle(danger ? Palette.red : Palette.muted)
      }

      Text(title).font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)

      if let detail, !detail.isEmpty {
        Text(detail).font(.system(size: 12)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
      }

      action.padding(.top, Space.xs)
    }
    .multilineTextAlignment(.center)
    .padding(Space.lg)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .accessibilityElement(children: .contain)
  }
}

extension DeviceMessage where Action == EmptyView {
  init(symbol: String? = nil, title: String, detail: String? = nil, danger: Bool = false, working: Bool = false) {
    self.init(symbol: symbol, title: title, detail: detail, danger: danger, working: working) { EmptyView() }
  }
}
