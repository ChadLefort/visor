import Accessibility
import SwiftUI
import VisorKit

struct InstanceNameSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  let machine: String
  @State private var name = ""
  @State private var picking = false

  private var saved: String { store.value(.instanceName)?.string ?? "" }
  private var color: String { store.value(.instanceColor)?.string ?? InstanceLook.colors.first ?? "" }
  private var icon: String? { store.value(.instanceIcon)?.string }

  var body: some View {
    Section {
      LabeledContent("Name") {
        TextField("Name", text: $name, prompt: Text("Tower"))
          .labelsHidden()
          .boardField()
          .frame(width: 260)
          .onSubmit(rename)
      }

      LabeledContent("Badge") {
        Button {
          picking = true
        } label: {
          PopUpLabel {
            HStack(spacing: Space.xs) {
              badge(icon, size: 20)
              Text(icon.map(Self.words) ?? "Letter")
            }
          }
        }
        .buttonStyle(.plain)
        .anchoredPopover(isPresented: $picking, arrowEdge: .bottom) { picker }
      }
    } header: {
      Text("This Visor")
    } footer: {
      Text("Each instance keeps its own chats, crons and projects.")
    }
    .onChange(of: saved, initial: true) { name = $1 }
  }

  private var picker: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      PopoverHeading("Color")

      HStack(spacing: Space.sm) {
        ForEach(InstanceLook.colors, id: \.self) { choice in
          let shade = Color(hexString: choice) ?? Palette.accent

          option(
            AXNameFromColor(NSColor(shade).cgColor).capitalized, chosen: choice == color,
            save: [.instanceColor: .string(choice)]
          ) {
            Circle().fill(shade).frame(width: 24, height: 24)
          }
        }
      }
      .padding(.horizontal, Space.sm)

      PopoverHeading("Icon")

      LazyVGrid(columns: [GridItem(.adaptive(minimum: 44), spacing: Space.xs)], spacing: Space.xs) {
        option("Letter", chosen: icon == nil, save: [.instanceIcon: .null]) { badge(nil, size: 28) }

        ForEach(InstanceLook.icons, id: \.self) { choice in
          option(Self.words(choice), chosen: choice == icon, save: [.instanceIcon: .string(choice)]) {
            badge(choice, size: 28)
          }
        }
      }
      .padding(.horizontal, Space.sm)
      .padding(.bottom, Space.sm)
    }
  }

  private func badge(_ icon: String?, size: CGFloat) -> some View {
    InstanceBadge(name: name.isEmpty ? machine : name, icon: icon, color: color, size: size)
  }

  private func option(
    _ title: String, chosen: Bool, save: [SettingKey: JSONValue], @ViewBuilder mark: () -> some View
  ) -> some View {
    let shape = RoundedRectangle(cornerRadius: Space.rowRadius, style: .continuous)

    return Button {
      Task { await store.save(app.queries, now: save) }
    } label: {
      mark()
        .padding(6)
        .overlay { shape.strokeBorder(chosen ? Palette.accent : .clear, lineWidth: 2) }
        .contentShape(shape)
    }
    .buttonStyle(.plain)
    .hint(title)
    .accessibilityAddTraits(chosen ? .isSelected : [])
  }

  private func rename() {
    let typed = name.trimmingCharacters(in: .whitespaces)

    Task { await store.save(app.queries, now: [.instanceName: typed.isEmpty ? .null : .string(typed)]) }
  }

  private static func words(_ icon: String) -> String {
    let words = icon.replacing("-", with: " ")

    return words.prefix(1).uppercased() + words.dropFirst()
  }
}
