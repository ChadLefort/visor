import SwiftUI
import VisorKit

struct VmChip: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var paneModel
  let folder: String
  let compact: Bool
  @State private var open = false
  @State private var busy: String?
  @State private var confirmingRemove = false

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }
  private var vm: Vm? { vms.value?.first { $0.folder == folder } }

  private var running: Bool { vm?.running ?? false }

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)

    Button {
      open.toggle()
    } label: {
      HStack(spacing: 0) {
        HStack(spacing: 6) {
          Image(systemName: "server.rack")
            .font(.system(size: 12))
            .foregroundStyle(Palette.muted)
          Text(RunsIn.label(folder)).foregroundStyle(Palette.text)
        }
        .padding(.horizontal, 10)

        Rectangle().fill(Palette.text.opacity(0.1)).frame(width: 1)

        HStack(spacing: 6) {
          Circle().fill(running ? Palette.green : Palette.dim).frame(width: 7, height: 7)

          if !compact {
            Text(statusText)
              .foregroundStyle(running ? Palette.green.mix(with: Palette.text, by: 0.35) : Palette.muted)
          }
        }
        .padding(.horizontal, compact ? 9 : 10)
        .frame(maxHeight: .infinity)
        .background(Palette.text.opacity(0.05))
      }
      .font(.system(size: 12))
      .lineLimit(1)
      .frame(height: 30)
      .clipShape(shape)
      .controlGlass(in: shape, tint: open ? Palette.accent.opacity(0.3) : nil)
      .contentShape(shape)
      .fixedSize()
    }
    .buttonStyle(.plain)
    .help(vm.map { "\($0.name) · \($0.running ? "Running" : "Stopped") · \($0.networkLabel)" } ?? "VM")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      popover
    }
    .task(id: folder) { await vms.load() }
  }

  private var statusText: String {
    guard let vm else { return "VM" }

    let state = vm.running ? "Running" : "Stopped"

    return vm.network.isEmpty ? state : "\(state) · \(vm.networkLabel)"
  }

  private var popover: some View {
    PopoverPanel(width: PopoverWidth.short) {
      PopoverHeading(RunsIn.label(folder), note: running ? "Running" : "Stopped")

      if let vm {
        VStack(alignment: .leading, spacing: 3) {
          Text("Network: \(vm.networkLabel)")
          if !vm.image.isEmpty { Text("Image: \(vm.shortImage)") }
          if vm.clone { Text("Clone workspace") }
        }
        .font(.system(size: 12))
        .foregroundStyle(Palette.dim)
        .padding(.horizontal, Space.sm)
        .padding(.bottom, Space.xs)

        PopoverSeparator()

        if let busy {
          HStack(spacing: Space.xs) {
            LoadingRing(size: .small)
            Text(busy).font(.system(size: 12.5)).foregroundStyle(Palette.muted)
          }
          .padding(.horizontal, Space.sm)
          .padding(.vertical, Space.xs)
        } else {
          PopoverRow("Open SSH terminal") {
            open = false
            paneStore.openVmTerminal(folder: vm.folder, name: vm.name, from: paneModel?.id)
          } lead: {
            Image(systemName: "apple.terminal").font(.system(size: 13)).foregroundStyle(Palette.muted)
          }
          .disabled(!vm.running)

          if vm.desktop {
            PopoverRow("Open desktop") {
              open = false
              paneStore.openVmDesktop(folder: vm.folder, name: vm.name, from: paneModel?.id)
            } lead: {
              Image(systemName: "desktopcomputer").font(.system(size: 13)).foregroundStyle(Palette.muted)
            }
          }

          PopoverSeparator()

          if vm.running {
            PopoverRow("Stop") {
              run("Stopping…", VmsService.stop(vm.folder))
            } lead: {
              Image(systemName: "stop.fill").font(.system(size: 12)).foregroundStyle(Palette.muted)
            }

            PopoverRow("Restart") {
              run("Restarting…", VmsService.restart(vm.folder))
            } lead: {
              Image(systemName: "arrow.clockwise").font(.system(size: 13)).foregroundStyle(Palette.muted)
            }
          } else {
            PopoverRow("Start") {
              run("Starting…", VmsService.start(vm.folder))
            } lead: {
              Image(systemName: "play.fill").font(.system(size: 12)).foregroundStyle(Palette.green)
            }
          }

          PopoverRow("Rebuild") {
            run("Rebuilding…", VmsService.rebuild(vm.folder))
          } lead: {
            Image(systemName: "arrow.trianglehead.2.clockwise.rotate.90")
              .font(.system(size: 13))
              .foregroundStyle(Palette.muted)
          }

          PopoverSeparator()

          if confirmingRemove {
            VStack(alignment: .leading, spacing: Space.xs) {
              let deletion = app.deletion(of: vm)

              Text(deletion.title).font(.system(size: 12.5, weight: .medium)).foregroundStyle(Palette.text)

              Text(deletion.lines.joined(separator: "\n\n"))
                .font(.system(size: 12))
                .foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)

              HStack(spacing: Space.xs) {
                Button("Cancel") { confirmingRemove = false }
                  .buttonStyle(BoardButtonStyle(small: true))

                Button(VmWords.shared.delete.action, role: .destructive) {
                  confirmingRemove = false
                  run("Deleting…", VmsService.remove(vm.folder))
                }
                .buttonStyle(BoardButtonStyle(prominent: true, small: true))
                .tint(Palette.red)
              }
            }
            .padding(.horizontal, Space.sm)
            .padding(.vertical, Space.xs)
          } else {
            PopoverRow("Delete VM…") {
              confirmingRemove = true
            } lead: {
              Image(systemName: "trash").font(.system(size: 13)).foregroundStyle(Palette.red)
            }
          }
        }
      } else {
        Text("No VM found for \(TerminalPaneModel.short(folder)).")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.dim)
          .padding(.horizontal, Space.sm)
          .padding(.vertical, Space.xs)
      }
    }
    .onDisappear { confirmingRemove = false }
  }

  private func run<Value>(_ label: String, _ mutation: Mutation<Value>) {
    busy = label

    Task {
      defer { busy = nil }

      _ = await app.attempt("VM action failed", mutation)
    }
  }
}
