import SwiftUI
import VisorKit

struct MacCronVmField: View {
  @Environment(AppModel.self) private var app
  @Binding var draft: CronDraft
  let disabled: Bool
  @State private var newName = ""
  @State private var creating = false
  @State private var createError: String?

  private var available: Cached<Bool> { app.queries[VmsService.available] }
  private var vms: Cached<[Vm]> { app.queries[VmsService.list] }

  var body: some View {
    Group {
      if available.value == false {
        Text("Install devvm from devvm.dev to run this cron's commands in a VM.")
          .font(.system(size: 12.5))
          .foregroundStyle(Palette.muted)
      } else {
        VStack(alignment: .leading, spacing: Space.xs) {
          Text("Run in a VM")
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(Palette.text)

          Picker("Run in a VM", selection: vmSelection) {
            Text("No VM, runs as you").tag("")

            ForEach(vmChoices, id: \.folder) { item in
              Text(item.name).tag(item.folder)
            }
          }
          .pickerStyle(.radioGroup)
          .labelsHidden()
          .disabled(disabled)

          if draft.vm != nil {
            Text(
              "Its commands run only in this VM and use only the logins you've given devvm. Without one, pushing, pull requests, SSH and publishing fail."
            )
            .font(.system(size: 12))
            .foregroundStyle(Palette.muted)
            .fixedSize(horizontal: false, vertical: true)
          }

          HStack(spacing: Space.xs) {
            TextField("new-vm-name", text: $newName)
              .boardField(mono: true)
              .disabled(disabled || creating)
              .onSubmit { createVm() }

            Button(creating ? "Making…" : "Make VM", action: createVm)
              .buttonStyle(BoardButtonStyle())
              .disabled(disabled || creating || newName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          }
          .padding(.top, Space.xxs)

          if creating {
            Text("The first VM builds devvm's image, which can take a while.")
              .font(.system(size: 12))
              .foregroundStyle(Palette.muted)
          }

          if let createError {
            Text(createError)
              .font(.system(size: 12))
              .foregroundStyle(Palette.red)
          }
        }
      }
    }
    .task {
      await available.load()
      if available.value != false { await vms.load() }
    }
  }

  private var vmSelection: Binding<String> {
    Binding(
      get: { draft.vm ?? "" },
      set: { draft.setVm($0.isEmpty ? nil : $0) }
    )
  }

  private var vmChoices: [(folder: String, name: String)] {
    let loaded = (vms.value ?? []).map { (folder: $0.folder, name: $0.folderName) }

    if let current = draft.vm, !loaded.contains(where: { $0.folder == current }) {
      let name = (current as NSString).lastPathComponent

      return loaded + [(folder: current, name: name.isEmpty ? current : name)]
    }

    return loaded
  }

  private func createVm() {
    let trimmed = newName.trimmingCharacters(in: .whitespacesAndNewlines)

    guard !trimmed.isEmpty, !creating else { return }

    creating = true
    createError = nil

    Task {
      defer { creating = false }

      do {
        let vm = try await app.queries.mutate(VmsService.create(name: trimmed))

        newName = ""
        draft.setVm(vm.folder)
      } catch {
        createError = error.localizedDescription
      }
    }
  }
}
