import SwiftUI

struct Toast: Identifiable, Equatable {
  let id = UUID()
  let message: String
  var detail: String?
}

extension View {
  func toast(_ toast: Binding<Toast?>, bottom: CGFloat = 16, undo: (() -> Void)? = nil) -> some View {
    overlay(alignment: .bottom) {
      if let shown = toast.wrappedValue {
        ToastView(toast: shown, undo: undo) { toast.wrappedValue = nil }
          .padding(.bottom, bottom)
          .transition(.move(edge: .bottom).combined(with: .opacity))
          .task(id: shown.id) {
            guard shown.detail == nil else { return }

            try? await Task.sleep(for: .seconds(8))
            if toast.wrappedValue == shown { toast.wrappedValue = nil }
          }
      }
    }
    .animation(.snappy, value: toast.wrappedValue)
  }
}

private struct ToastView: View {
  let toast: Toast
  let undo: (() -> Void)?
  let close: () -> Void

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      VStack(alignment: .leading, spacing: 4) {
        Text(toast.message).font(.subheadline).foregroundStyle(Palette.text).lineLimit(2)

        if let detail = toast.detail {
          Text(detail).font(.footnote).foregroundStyle(Palette.muted)
            .fixedSize(horizontal: false, vertical: true)
            .textSelection(.enabled)
        }
      }

      if let undo {
        Button("Undo", action: undo).font(.subheadline.weight(.semibold)).tint(Palette.accent)
      }

      if toast.detail != nil {
        Button("Close", systemImage: "xmark", action: close)
          .labelStyle(.iconOnly)
          .buttonStyle(.plain)
          .foregroundStyle(Palette.muted)
      }
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
    .controlGlass(in: .rect(cornerRadius: 22), interactive: false)
    .frame(maxWidth: 480)
    .padding(.horizontal, 16)
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier("toast")
  }
}
