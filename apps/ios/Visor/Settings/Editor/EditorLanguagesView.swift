import SwiftUI
import VisorKit

struct EditorLanguagesSection: View {
  @Binding var languages: [String: LanguageSetting]

  private var configured: [String] { languages.keys.sorted() }

  private var available: [String] {
    let taken = Set(configured)

    return InAppEditorSettings.usualLanguages.filter { !taken.contains($0) }.sorted()
  }

  var body: some View {
    Section {
      ForEach(configured, id: \.self) { name in
        NavigationLink {
          EditorLanguageDetailView(
            name: name,
            setting: Binding(
              get: { languages[name] ?? LanguageSetting() },
              set: { languages[name] = $0 }
            ),
            remove: { languages.removeValue(forKey: name) }
          ).ignoresOtherPanesKeyboard()
        } label: {
          HStack {
            Text(name)
            Spacer()
            Text(summary(for: languages[name] ?? LanguageSetting()))
              .font(.footnote)
              .foregroundStyle(Palette.muted)
              .lineLimit(1)
          }
        }
      }
      .onDelete { offsets in
        for index in offsets where configured.indices.contains(index) {
          languages.removeValue(forKey: configured[index])
        }
      }

      if !available.isEmpty {
        Menu {
          ForEach(available, id: \.self) { name in
            Button(name) { languages[name] = LanguageSetting() }
          }
        } label: {
          Label("Add a language", systemImage: "plus")
        }
      }
    } header: {
      Text("Languages")
    } footer: {
      Text("Override indentation, word wrap or format on save for a single language.")
    }
    .listRowBackground(Palette.panel)
  }

  private func summary(for setting: LanguageSetting) -> String {
    var parts: [String] = []

    if let width = setting.width { parts.append("\(width)") }
    if let tabs = setting.tabs { parts.append(tabs ? "Tabs" : "Spaces") }
    if let wrap = setting.wrap { parts.append(wrap ? "Wrap" : "No wrap") }
    if let format = setting.format { parts.append(format ? "Format" : "No format") }

    return parts.isEmpty ? "Defaults" : parts.joined(separator: " · ")
  }
}

private enum LanguageTriChoice: String, CaseIterable, Hashable {
  case inherit, on, off

  init(_ value: Bool?) {
    switch value {
    case nil: self = .inherit
    case true: self = .on
    case false: self = .off
    }
  }

  var boolValue: Bool? {
    switch self {
    case .inherit: nil
    case .on: true
    case .off: false
    }
  }
}

private struct EditorLanguageDetailView: View {
  @Environment(\.dismiss) private var dismiss
  let name: String
  @Binding var setting: LanguageSetting
  let remove: () -> Void

  var body: some View {
    SettingsList {
      Section {
        Stepper(
          value: Binding(
            get: { setting.width ?? 0 },
            set: { value in
              setting.width = value > 0 && InAppEditorSettings.acceptsIndentWidth(value) ? value : nil
            }
          ),
          in: 0...InAppEditorSettings.maxIndentWidth
        ) {
          HStack {
            Text("Indent width")
            Spacer()
            Text(setting.width.map(String.init) ?? "Default").foregroundStyle(Palette.muted)
          }
        }

        choicePicker("Indent with", first: "Tabs", second: "Spaces", value: $setting.tabs)
        choicePicker("Word wrap", first: "On", second: "Off", value: $setting.wrap)
        choicePicker("Format on save", first: "On", second: "Off", value: $setting.format)
      }
      .listRowBackground(Palette.panel)

      Section {
        Button("Remove settings for \(name)", role: .destructive) {
          remove()
          dismiss()
        }
      }
      .listRowBackground(Palette.panel)
    }
    .pageTitle(name)
  }

  private func choicePicker(_ title: String, first: String, second: String, value: Binding<Bool?>) -> some View {
    Picker(
      title,
      selection: Binding(
        get: { LanguageTriChoice(value.wrappedValue) },
        set: { value.wrappedValue = $0.boolValue }
      )
    ) {
      Text("Default").tag(LanguageTriChoice.inherit)
      Text(first).tag(LanguageTriChoice.on)
      Text(second).tag(LanguageTriChoice.off)
    }
  }
}
