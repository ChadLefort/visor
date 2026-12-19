import SwiftUI
import VisorKit

struct UsageRing: View {
  let percent: Double

  var body: some View {
    Ring(percent: percent, color: RingChip.usage(percent))
      .overlay {
        Text("\(Int(percent.rounded()))")
          .font(.system(size: 11, weight: .bold, design: .rounded))
          .foregroundStyle(Palette.text)
      }
      .frame(width: 28, height: 28)
  }
}

extension View {
  func usageSheet(isPresented: Binding<Bool>) -> some View { modifier(UsagePresenting(isPresented: isPresented)) }
}

private struct UsagePresenting: ViewModifier {
  @Environment(AppModel.self) private var app
  @Binding var isPresented: Bool

  func body(content: Content) -> some View {
    content.sheet(isPresented: $isPresented) {
      UsageSheet(app).failureAlert()
    }
  }
}
