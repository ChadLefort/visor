import SwiftUI
import VisorKit

struct VmsSection: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var paneModel
  @State private var query = ""
  @State private var busy: [String: String] = [:]
  @State private var removing: Vm?
  @State private var rebuilding: Vm?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    Group {
      if let items = vms.value {
        let shown = filtered(items)

        VStack(alignment: .leading, spacing: Space.md) {
          ServerPanel(title: nil) {
            VmControls(query: $query) { await vms.refresh() }
            VmsTable(
              items: shown, busy: busy,
              openTerminal: { paneStore.openVmTerminal(folder: $0.folder, name: $0.name, from: paneModel?.id) },
              openDesktop: { paneStore.openVmDesktop(folder: $0.folder, name: $0.name, from: paneModel?.id) },
              act: { perform($0, on: $1) },
              rebuild: { if VmRebuild(of: $0).question == nil { perform(.rebuild, on: $0) } else { rebuilding = $0 } },
              askRemove: { removing = $0 }
            )
            .frame(maxHeight: VmsTable.height(rows: shown.count))
          }
        }
        .frame(maxWidth: ServersLook.widest, maxHeight: .infinity, alignment: .top)
        .padding(.horizontal, ServersLook.side)
        .padding(.top, Space.md)
        .padding(.bottom, Space.pageBottom)
        .frame(maxWidth: .infinity)
      } else if vms.loading {
        VmsGhost()
      } else {
        ResourceStatus(resource: vms, failure: "Can't read the VMs", ghosted: true)
      }
    }
    .task { await vms.watch() }
    .confirmsDeletion(of: $removing) { perform(.remove, on: $0) }
    .confirmsRebuild(of: $rebuilding) { perform(.rebuild, on: $0) }
  }

  static func note(_ items: [Vm]) -> String {
    guard !items.isEmpty else { return "No VMs" }

    let running = items.count(where: \.running)
    let total = "\(items.count) \(items.count == 1 ? "VM" : "VMs")"

    return "\(total) · \(running) running"
  }

  private func filtered(_ items: [Vm]) -> [Vm] {
    let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

    guard !needle.isEmpty else { return items }

    return items.filter {
      $0.name.lowercased().contains(needle)
        || $0.folder.lowercased().contains(needle)
        || $0.image.lowercased().contains(needle)
        || $0.networkLabel.lowercased().contains(needle)
    }
  }

  private func perform(_ action: VmAction, on vm: Vm) {
    guard busy[vm.folder] == nil else { return }

    let label =
      switch action {
      case .start: "Starting…"
      case .stop: "Stopping…"
      case .restart: "Restarting…"
      case .rebuild: VmRebuild(of: vm).pending
      case .remove: "Deleting…"
      case .fetch: "Fetching…"
      }

    busy[vm.folder] = label

    Task {
      defer { busy[vm.folder] = nil }

      switch action {
      case .start: _ = await app.attempt("Couldn't start \(vm.label)", VmsService.start(vm.folder))
      case .stop: _ = await app.attempt("Couldn't stop \(vm.label)", VmsService.stop(vm.folder))
      case .restart: _ = await app.attempt("Couldn't restart \(vm.label)", VmsService.restart(vm.folder))
      case .rebuild: _ = await app.attempt(VmRebuild(of: vm).failed, VmsService.rebuild(vm.folder))
      case .remove: _ = await app.attempt("Couldn't delete \(vm.label)", VmsService.remove(vm.folder))
      case .fetch: _ = await app.attempt("Couldn't fetch from \(vm.label)", VmsService.fetch(vm.folder))
      }
    }
  }
}

struct VmsGhost: View {
  var body: some View {
    ContainersGhost(label: "Loading the VMs") { VmControls(query: .constant("")) {}.disabled(true) }
  }
}

private struct VmControls: View {
  @Binding var query: String
  let refresh: () async -> Void

  var body: some View {
    HStack(spacing: Space.xs) {
      DeskSearchField(prompt: "Filter VMs, images, folders…", text: $query, width: nil)
        .verbatimInput()
        .environment(\.toolbarItemSpaced, true)
        .frame(maxWidth: 340)

      Spacer(minLength: Space.md)

      Button("Refresh", systemImage: "arrow.clockwise") { Task { await refresh() } }
        .buttonStyle(BoardButtonStyle())
        .help("Reload VMs")
    }
  }
}

private struct VmsTable: View {
  private static let cell: CGFloat = 36
  private static let row: CGFloat = 44
  private static let head: CGFloat = 32
  private static let rebuildStep: CGFloat = 80
  private static let detailRoom: CGFloat = 720
  private static let imageRoom: CGFloat = 920
  private static let actionRoom: CGFloat = 540

  let items: [Vm]
  let busy: [String: String]
  let openTerminal: (Vm) -> Void
  let openDesktop: (Vm) -> Void
  let act: (VmAction, Vm) -> Void
  let rebuild: (Vm) -> Void
  let askRemove: (Vm) -> Void
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var selected: Vm.ID?
  @State private var width: CGFloat = 0

  static func height(rows: Int) -> CGFloat { head + CGFloat(max(rows, 2)) * row }

  private var compact: Bool { width > 0 && width < Self.actionRoom }

  var body: some View {
    Table(items, selection: $selected) {
      TableColumn("Name") { vm in
        HStack(spacing: Space.xs) {
          Circle().fill(vm.running ? Palette.green : Palette.dim).frame(width: 8, height: 8)
            .accessibilityLabel(vm.running ? "Running" : "Stopped")
          Text(vm.label).foregroundStyle(Palette.text).help(vm.name)

          if vm.clone {
            Text("clone")
              .font(.system(size: 10.5, weight: .medium))
              .foregroundStyle(Palette.accent)
              .padding(.horizontal, 6)
              .padding(.vertical, 2)
              .background(Palette.accent.opacity(0.12), in: Capsule())
          }
        }
        .frame(minHeight: Self.cell)
      }
      .width(min: 150, ideal: compact ? 150 : 200)

      TableColumn("Status") { vm in
        if let state = busy[vm.folder] {
          HStack(spacing: Space.xs) {
            LoadingRing(size: .mini)
            Text(state).foregroundStyle(Palette.muted)
          }
        } else {
          Text(vm.running ? "Running" : "Stopped")
            .foregroundStyle(vm.running ? Palette.green : Palette.muted)
        }
      }
      .width(compact ? 90 : 108)

      if width == 0 || width >= Self.detailRoom {
        TableColumn("Network") { vm in
          Text(vm.networkLabel).foregroundStyle(Palette.muted)
        }
        .width(96)
      }

      if width == 0 || width >= Self.imageRoom {
        TableColumn("Image") { vm in
          Text(vm.shortImage)
            .font(.mono(.caption))
            .foregroundStyle(Palette.dim)
            .truncationMode(.middle)
            .help(vm.image)
        }
        .width(min: 100, ideal: 150)
      }

      if width == 0 || width >= Self.detailRoom {
        TableColumn("Folder") { vm in
          Text(TerminalPaneModel.short(vm.folder))
            .font(.mono(.caption))
            .foregroundStyle(Palette.dim)
            .truncationMode(.head)
            .help(vm.folder)
        }
        .width(min: 120, ideal: 200)
      }

      TableColumn("Actions") { vm in
        let working = busy[vm.folder] != nil

        HStack(spacing: Space.xxs) {
          if vm.desktop, !compact {
            actionButton("Desktop", symbol: "desktopcomputer", disabled: working) { openDesktop(vm) }
          }

          if vm.running {
            actionButton("SSH", symbol: "apple.terminal", disabled: working) { openTerminal(vm) }

            if !compact {
              actionButton("Stop", symbol: "stop.fill", disabled: working) { act(.stop, vm) }
              actionButton("Restart", symbol: "arrow.clockwise", disabled: working) { act(.restart, vm) }
            }
          } else {
            actionButton("Start", symbol: "play.fill", disabled: working) { act(.start, vm) }
          }

          if compact {
            Menu("More", systemImage: "ellipsis") { menu(vm) }
              .labelStyle(.iconOnly)
              .menuStyle(.button)
              .menuIndicator(.hidden)
              .buttonStyle(HoverRowStyle(radius: 6))
              .foregroundStyle(Palette.muted)
              .frame(width: 24, height: 24)
              .disabled(working)
              .hint("More")
          } else {
            actionButton(
              VmRebuild(of: vm).action, symbol: "arrow.trianglehead.2.clockwise.rotate.90", disabled: working
            ) { rebuild(vm) }
            actionButton("Delete", symbol: "trash", tint: Palette.red, disabled: working) { askRemove(vm) }
          }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
      }
      .width(compact ? 72 : 184)
    }
    // oxlint-disable-next-line visor/comments -- NSTableView grows columns to fill when made but never shrinks them back
    .id(Int(width / Self.rebuildStep))
    .font(.desk(.body))
    .lineLimit(1)
    .tableStyle(.inset(alternatesRowBackgrounds: false))
    .scrollContentBackground(.hidden)
    .tableEdgeFades()
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .contextMenu(forSelectionType: Vm.ID.self) { ids in
      if let vm = items.first(where: { ids.contains($0.id) }) {
        menu(vm).disabled(busy[vm.folder] != nil)
      }
    } primaryAction: { ids in
      if let vm = items.first(where: { ids.contains($0.id) }), vm.running { openTerminal(vm) }
    }
    .overlay {
      if items.isEmpty {
        Text("No matching VMs.").font(.desk(.body)).foregroundStyle(Palette.dim)
      }
    }
  }

  @ViewBuilder private func menu(_ vm: Vm) -> some View {
    if vm.desktop {
      Button("Open desktop", systemImage: "desktopcomputer") { openDesktop(vm) }
    }

    if vm.running {
      Button("Open SSH terminal", systemImage: "apple.terminal") { openTerminal(vm) }
      Divider()
      Button("Stop", systemImage: "stop.fill") { act(.stop, vm) }
      Button("Restart", systemImage: "arrow.clockwise") { act(.restart, vm) }
    } else {
      if vm.desktop { Divider() }
      Button("Start", systemImage: "play.fill") { act(.start, vm) }
    }

    let words = VmRebuild(of: vm)

    Button(
      words.question == nil ? words.action : "\(words.action)…",
      systemImage: "arrow.trianglehead.2.clockwise.rotate.90"
    ) { rebuild(vm) }
    Divider()
    Button("Copy name", systemImage: "doc.on.doc") { Clipboard.copy(vm.name) }
    Button("Copy folder", systemImage: "doc.on.doc") { Clipboard.copy(vm.folder) }
    Divider()
    Button("Delete VM…", systemImage: "trash", role: .destructive) { askRemove(vm) }
  }

  private func actionButton(
    _ title: String, symbol: String, tint: Color = Palette.muted, disabled: Bool, action: @escaping () -> Void
  ) -> some View {
    Button(title, systemImage: symbol, action: action)
      .labelStyle(.iconOnly)
      .font(.system(size: 12))
      .foregroundStyle(tint)
      .buttonStyle(HoverRowStyle(radius: 6))
      .frame(width: 24, height: 24)
      .disabled(disabled)
      .help(title)
  }
}
