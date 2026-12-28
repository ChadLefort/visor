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
  @State private var confirming: VmAction?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }
  private var vm: Vm? { vms.value?.first { $0.folder == folder } }

  private var running: Bool { vm?.running ?? false }

  var body: some View {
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
      .font(.desk(.caption))
      .lineLimit(1)
      .headerChip(open: open)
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
        .font(.desk(.caption))
        .foregroundStyle(Palette.dim)
        .padding(.horizontal, Space.sm)
        .padding(.bottom, Space.xs)

        PopoverSeparator()

        if let busy {
          HStack(spacing: Space.xs) {
            LoadingRing(size: .small)
            Text(busy).font(.desk(.caption)).foregroundStyle(Palette.muted)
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

          let rebuild = VmRebuild(of: vm)

          if let question = rebuild.question, confirming == .rebuild {
            confirmation(question.title, question.lines, action: rebuild.action) {
              run(rebuild.pending, VmsService.rebuild(vm.folder))
            }
          } else {
            PopoverRow(rebuild.question == nil ? rebuild.action : "\(rebuild.action)…") {
              if rebuild.question == nil {
                run(rebuild.pending, VmsService.rebuild(vm.folder))
              } else {
                confirming = .rebuild
              }
            } lead: {
              Image(systemName: "arrow.trianglehead.2.clockwise.rotate.90")
                .font(.system(size: 13))
                .foregroundStyle(Palette.muted)
            }
          }

          PopoverSeparator()

          if confirming == .remove {
            let deletion = app.deletion(of: vm)

            confirmation(deletion.title, deletion.lines, action: VmWords.shared.delete.action) {
              run("Deleting…", VmsService.remove(vm.folder))
            }
          } else {
            PopoverRow("Delete VM…") {
              confirming = .remove
            } lead: {
              Image(systemName: "trash").font(.system(size: 13)).foregroundStyle(Palette.red)
            }
          }
        }
      } else {
        Text("No VM found for \(TerminalPaneModel.short(folder)).")
          .font(.desk(.caption))
          .foregroundStyle(Palette.dim)
          .padding(.horizontal, Space.sm)
          .padding(.vertical, Space.xs)
      }
    }
    .onDisappear { confirming = nil }
  }

  private func confirmation(
    _ title: String, _ lines: [String], action: String, confirm: @escaping () -> Void
  ) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Text(title).font(.desk(.caption, weight: .medium)).foregroundStyle(Palette.text)

      Text(lines.joined(separator: "\n\n"))
        .font(.desk(.caption))
        .foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)

      PopoverAnswers(
        dismiss: PopoverAnswer(label: "Cancel") { confirming = nil },
        confirm: PopoverAnswer(label: action, role: .destructive) {
          confirming = nil
          confirm()
        },
        small: true, startsOnConfirm: false
      )
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.xs)
  }

  private func run<Value>(_ label: String, _ mutation: Mutation<Value>) {
    busy = label

    Task {
      defer { busy = nil }

      _ = await app.attempt("VM action failed", mutation)
    }
  }
}
