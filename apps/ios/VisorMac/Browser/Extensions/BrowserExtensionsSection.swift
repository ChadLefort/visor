import SwiftUI
import VisorKit

struct BrowserExtensionsSection: View {
  @State private var library = ExtensionLibrary.shared
  @State private var request = ExtensionRequest()
  @State private var link = ""

  var body: some View {
    Section {
      ForEach(library.added) { AddedExtensionRow(item: $0, library: library) }

      LabeledContent {
        HStack(spacing: Space.sm) {
          if request.running { LoadingRing(size: .mini) }

          TextField(
            "Chrome Web Store link", text: $link, prompt: Text(verbatim: "chromewebstore.google.com/detail/…")
          )
          .labelsHidden()
          .boardField()
          .frame(width: 320)
          .onSubmit(add)

          Button("Add…", action: add)
            .buttonStyle(BoardButtonStyle())
            .disabled(request.running || link.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      } label: {
        Text("Add an extension")
        Text(request.problem ?? "Paste its Chrome Web Store link.")
      }
    } header: {
      Text("Extensions")
    } footer: {
      Text(
        "For Visor's own browser. They come from the Chrome Web Store, and new versions arrive the next time Visor starts."
      )
    }
    .listRowBackground(Palette.panel)
    .asksToAdd(request)
    .onChange(of: request.offer) { if $1 != nil { link = "" } }
  }

  private func add() {
    guard let id = StoreExtension.id(typed: link) else {
      request.problem = "That isn't an extension's page in the Chrome Web Store."

      return
    }

    if let item = library.added.first(where: { $0.id == id }) {
      request.problem = "\(item.name) is already here."
    } else {
      request.ask(for: id)
    }
  }
}

private struct AddedExtensionRow: View {
  let item: AddedExtension
  let library: ExtensionLibrary
  @State private var removing = false
  @State private var updating = false

  private var unpacked: UnpackedExtension? { library.unpacked[item.id] }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      HStack(spacing: Space.sm) {
        ExtensionIcon(image: unpacked?.image, size: 28).foregroundStyle(Palette.muted).frame(width: 28, height: 28)

        VStack(alignment: .leading, spacing: 2) {
          Text(item.name).font(.system(size: 15, weight: .medium)).foregroundStyle(Palette.text)

          if let detail { Text(detail).font(.system(size: 13)).foregroundStyle(Palette.muted) }
        }

        Spacer(minLength: Space.sm)

        if library.work[item.id] == .running { LoadingRing(size: .mini) }

        if !item.comesWithVisor { Button("Remove…") { removing = true }.buttonStyle(BoardButtonStyle()) }

        Toggle(item.name, isOn: Binding(get: { item.isOn }, set: { library.turn(item.id, on: $0) }))
          .labelsHidden()
          .toggleStyle(BoardSwitchStyle())
      }

      if item.isOn {
        VStack(alignment: .leading, spacing: Space.xs) {
          HStack {
            Text("Allow in ticket chats").font(.system(size: 13)).foregroundStyle(Palette.text)
            Spacer(minLength: Space.sm)
            Toggle(
              "Allow \(item.name) in ticket chats",
              isOn: Binding(get: { item.inTicketChats }, set: { library.allow(item.id, inTicketChats: $0) })
            )
            .labelsHidden()
            .toggleStyle(BoardSwitchStyle())
          }

          ForEach(unpacked?.shortcuts ?? [], id: \.command) { shortcut in
            Text(words(for: shortcut)).font(.system(size: 13)).foregroundStyle(Palette.muted)
          }

          if case .failed(let reason) = library.work[item.id] {
            SettingsAction(title: "It isn't working", detail: reason) {
              Button("Try Again") { library.retry(item.id) }
            }
          }

          if library.wantsMore[item.id] != nil {
            SettingsAction(title: "A new version wants more access") {
              Button("Review…") { updating = true }
            }
          }
        }
        .padding(.leading, 28 + Space.sm)
      }
    }
    .padding(.vertical, Space.xxs)
    .confirmationDialog("Remove “\(item.name)”?", isPresented: $removing, titleVisibility: .visible) {
      Button("Remove", role: .destructive) { library.remove(item.id) }
    } message: {
      Text("Its settings and data in Visor's browser are deleted.")
    }
    .alert("Update “\(item.name)”?", isPresented: $updating, presenting: library.wantsMore[item.id]) { _ in
      Button("Update") { library.acceptUpdate(of: item.id) }
      Button("Not Now", role: .cancel) {}
    } message: { extra in
      Text(ExtensionQuestion.updating(extra))
    }
  }

  private var detail: String? {
    if item.comesWithVisor { return "Blocks ads and trackers. Local addresses are left alone." }

    return unpacked.map { "Version \($0.manifest.version)" }
  }

  private func words(for shortcut: ExtensionShortcut) -> String {
    let about = shortcut.pressesButton ? "Opens \(item.name)" : shortcut.about ?? shortcut.command

    return ExtensionBridge.isTaken(shortcut.chord)
      ? "\(shortcut.chord.macLabel) is one of Visor's own keys, so it doesn't reach \(item.name). \(about) needs a click."
      : "\(shortcut.chord.macLabel)  \(about)"
  }
}
