import SwiftUI
import VisorKit

struct VmPicker: View {
  @Environment(AppModel.self) private var app
  let selected: String?
  let onChoose: (String?) -> Void
  @State private var open = false
  @State private var newName = ""
  @State private var creating = false

  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  private var label: String {
    guard let selected else { return "Its own VM" }

    return vms.value?.first { $0.folder == selected }?.folderName
      ?? selected.split(separator: "/").last.map(String.init)
      ?? selected
  }

  var body: some View {
    Button {
      open.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        Text(label).lineLimit(1)
        Image(systemName: "chevron.up.chevron.down").font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.dim)
      }
      .font(.system(size: 13))
      .foregroundStyle(Palette.text)
      .boardChip()
    }
    .buttonStyle(.plain)
    .help("Which VM holds this worktree")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.rich) {
        PopoverHeading("VM")

        PopoverRow(
          "Its own VM", detail: "Made for this worktree", selected: selected == nil
        ) {
          choose(nil)
        } lead: {
          Image(systemName: "plus.rectangle.on.rectangle")
            .font(.system(size: 13))
            .foregroundStyle(Palette.muted)
        }

        ForEach(vms.value ?? []) { vm in
          PopoverRow(
            vm.folderName,
            detail:
              "\(vm.running ? "Running" : "Stopped") · \(vm.networkLabel) · \(TerminalPaneModel.short(vm.folder))",
            selected: selected == vm.folder
          ) {
            choose(vm.folder)
          } lead: {
            Circle()
              .fill(vm.running ? Palette.green : Palette.dim)
              .frame(width: 8, height: 8)
          }
        }

        PopoverSeparator()

        HStack(spacing: Space.xs) {
          TextField("new-vm-name", text: $newName)
            .textFieldStyle(.plain)
            .font(.mono(12.5))
            .padding(.horizontal, Space.sm)
            .frame(height: 28)
            .background(Palette.text.opacity(0.05), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            .disabled(creating)
            .onSubmit { create() }

          Button(creating ? "Making…" : "New VM") { create() }
            .buttonStyle(BoardButtonStyle(height: 28))
            .disabled(creating || newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .padding(.horizontal, Space.xs)
        .padding(.vertical, Space.xxs)
      }
      .task { await vms.load() }
    }
    .task { await vms.load() }
  }

  private func choose(_ folder: String?) {
    onChoose(folder)
    open = false
  }

  private func create() {
    let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, !creating else { return }

    creating = true

    Task {
      defer { creating = false }

      if let created = await app.attempt("Couldn't create the VM", VmsService.create(name: trimmed)) {
        newName = ""
        choose(created.folder)
      }
    }
  }
}
