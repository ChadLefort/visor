import SwiftUI

struct TalkButton: View {
  @Environment(AppModel.self) private var app
  @Environment(TalkPanel.self) private var talkPanel
  private static let rim: CGFloat = 8

  var body: some View {
    let open = talkPanel.drawer != nil

    Button {
      app.toggleTalkDrawer()
    } label: {
      Label {
        Text("Talk to Visor")
      } icon: {
        TalkRowMark(glows: false)
      }
    }
    .buttonStyle(ToolbarButtonStyle(iconOnly: true, diameter: TalkRowMark.size + Self.rim * 2))
    .background { if open { Circle().fill(Palette.accent.opacity(0.22)) } }
    .overlay { if open { Circle().strokeBorder(Palette.accent.opacity(0.5)) } }
    .accessibilityAddTraits(open ? .isSelected : [])
    .hint("Talk to Visor", keys: TalkHotKey.label)
  }
}
