import SwiftUI

struct RestartNotice: View {
  var body: some View {
    Section {
      Text("Restart Visor's backend to apply saved changes.").font(.footnote).foregroundStyle(Palette.muted)
    }
    .listRowBackground(Palette.panel)
  }
}

struct SaveBar: View {
  let count: Int
  var canSave = true
  let discard: () -> Void
  let save: () async -> Void

  #if canImport(UIKit)
    private static let saveTitle = "Save"
  #else
    private static let saveTitle = "Save changes"
  #endif

  var body: some View {
    HStack(spacing: 14) {
      VStack(alignment: .leading, spacing: 1) {
        Text(count == 1 ? "1 unsaved change" : "\(count) unsaved changes").font(
          .subheadline.weight(.semibold))
      }

      Spacer()

      Button("Discard", action: discard).foregroundStyle(Palette.text)

      Button(Self.saveTitle) { Task { await save() } }
        .fontWeight(.semibold)
        .glassButton(prominent: true)
        .foregroundStyle(Palette.onAccent)
        .disabled(!canSave)
    }
    .padding(.horizontal, 18)
    .padding(.vertical, 12)
    .controlGlass(in: .capsule, interactive: false)
    .padding(.horizontal, 12)
  }
}
