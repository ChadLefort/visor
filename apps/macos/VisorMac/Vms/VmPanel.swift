import SwiftUI
import VisorKit

struct VmPanel: View {
  @Environment(AppModel.self) private var app
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.paneModel) private var paneModel
  let folder: String
  let close: () -> Void
  @State private var confirming: VmAction?

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }
  private var vm: Vm? { vms.value?.first { $0.folder == folder } }

  var body: some View {
    PopoverPanel(width: PopoverWidth.short) {
      PopoverHeading(RunsIn.label(folder), note: vm.map { $0.running ? "Running" : "Stopped" })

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

        DeskDivider()

        if let busy = app.work(on: vm)?.pending(vm) {
          HStack(spacing: Space.xs) {
            LoadingRing(size: .small)
            Text(busy).font(.desk(.caption)).foregroundStyle(Palette.muted)
          }
          .padding(.horizontal, Space.sm)
          .padding(.vertical, Space.xs)
        } else {
          PopoverRow("Open SSH terminal") {
            close()
            paneStore.openVmTerminal(folder: vm.folder, name: vm.name, from: paneModel?.id)
          } lead: {
            Image(systemName: "apple.terminal").font(.system(size: 13)).foregroundStyle(Palette.muted)
          }
          .disabled(!vm.running)

          DeskDivider()

          if vm.running {
            PopoverRow("Stop") {
              perform(.stop, on: vm)
            } lead: {
              Image(systemName: "stop.fill").font(.system(size: 12)).foregroundStyle(Palette.muted)
            }

            PopoverRow("Restart") {
              perform(.restart, on: vm)
            } lead: {
              Image(systemName: "arrow.clockwise").font(.system(size: 13)).foregroundStyle(Palette.muted)
            }
          } else {
            PopoverRow("Start") {
              perform(.start, on: vm)
            } lead: {
              Image(systemName: "play.fill").font(.system(size: 12)).foregroundStyle(Palette.green)
            }
          }

          let rebuild = VmRebuild(of: vm)

          if let question = rebuild.question, confirming == .rebuild {
            confirmation(question.title, question.lines, action: rebuild.action) {
              perform(.rebuild, on: vm, confirmed: true)
            }
          } else {
            PopoverRow(rebuild.question == nil ? rebuild.action : "\(rebuild.action)…") {
              if rebuild.question == nil {
                perform(.rebuild, on: vm)
              } else {
                confirming = .rebuild
              }
            } lead: {
              Image(systemName: "arrow.trianglehead.2.clockwise.rotate.90")
                .font(.system(size: 13))
                .foregroundStyle(Palette.muted)
            }
          }

          DeskDivider()

          if confirming == .remove {
            let deletion = app.deletion(of: vm)

            confirmation(deletion.title, deletion.lines, action: VmWords.shared.delete.action) {
              perform(.remove, on: vm)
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
        Text(vms.loading ? "Looking for the VM…" : vms.problem ?? "No VM found for \(TildePath.short(folder)).")
          .font(.desk(.caption))
          .foregroundStyle(Palette.dim)
          .padding(.horizontal, Space.sm)
          .padding(.vertical, Space.xs)
      }
    }
    .task(id: folder) { await vms.load() }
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

  private func perform(_ action: VmAction, on vm: Vm, confirmed: Bool = false) {
    Task { await app.perform(action, on: vm, confirmed: confirmed) }
  }
}
