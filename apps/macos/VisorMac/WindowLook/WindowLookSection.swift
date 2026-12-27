import SwiftUI
import VisorKit

struct WindowLookSection<More: View>: View {
  @Environment(\.accessibilityReduceTransparency) private var plain
  @ViewBuilder let more: More

  var body: some View {
    @Bindable var look = WindowLook.shared
    @Bindable var glass = GlassLook.shared

    Section {
      LabeledContent {
        HStack(spacing: Space.sm) {
          BoardSlider(value: $look.opacity, range: WindowOpacity.range).accessibilityLabel("Window opacity")
          Text(look.opacity, format: .percent.precision(.fractionLength(0)))
            .font(.mono(.caption))
            .frame(width: 64, alignment: .trailing)
        }
      } label: {
        Text("Window opacity")
        Text("How much of the desktop shows through the window")
      }

      LabeledContent {
        DeskSegments(
          label: "Glass", selection: $glass.level, choices: GlassLevel.allCases.map { ($0, $0.title) })
      } label: {
        Text("Glass")
        Text("How much shows through the sidebar, popups and controls")
      }

      more
    } header: {
      Text("Window")
    } footer: {
      Text(plain ? "Reduce Transparency is on in System Settings, so Visor draws solid." : "This Mac only.")
    }
    .disabled(plain)
    .listRowBackground(Palette.panel)
  }
}

struct WindowWidthRows: View {
  @Environment(DrawerWidths.self) private var drawers

  var body: some View {
    @Bindable var look = WindowLook.shared

    LabeledContent {
      HStack(spacing: Space.sm) {
        BoardSlider(value: $look.readingWidth, range: 0...1).accessibilityLabel("Conversation width")
        Text(readingWidthLabel(look.readingWidth)).font(.mono(.caption)).frame(width: 64, alignment: .trailing)
      }
    } label: {
      Text("Conversation width")
      Text("How wide the transcript and composer run, from compact to the whole pane")
    }

    LabeledContent {
      Text("\(Int(drawers.navigation.opening)) pt").font(.mono(.caption))
    } label: {
      Text("Sidebar width")
      Text("Drag the sidebar's edge to change it")
    }

    LabeledContent {
      Text("\(Int(drawers.details.opening)) pt").font(.mono(.caption))
    } label: {
      Text("Details width")
      Text("Drag the details drawer's edge to change it")
    }
  }

  private func readingWidthLabel(_ widening: Double) -> String {
    switch widening {
    case ..<0.005: "Compact"
    case 0.995...: "Full"
    default: widening.formatted(.percent.precision(.fractionLength(0)))
    }
  }
}
