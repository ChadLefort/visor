import SwiftUI
import VisorKit

struct PullIcon: View {
  let state: PullState
  let stage: String
  let label: String
  let size: CGFloat

  init(pull: GithubPull, size: CGFloat = 16) {
    self.size = size
    state = pull.state
    stage = pull.conflicts ? "stopped" : pull.stage
    label = pull.conflicts ? "\(pull.statusLabel), conflicts with the base branch" : pull.statusLabel
  }

  init(part: GithubStack.Part, size: CGFloat = 16) {
    self.size = size
    state = part.state
    stage = part.stage
    label = part.statusLabel
  }

  var body: some View {
    Image(
      systemName: state == .merged ? "arrow.triangle.merge" : state == .closed ? "xmark.circle" : "arrow.triangle.pull"
    )
    .font(.system(size: size, weight: .semibold))
    .foregroundStyle(Palette.stage(stage))
    .frame(width: size + 6)
    .accessibilityLabel(label)
  }
}

struct StackStep<Mark: View>: View {
  @ViewBuilder let mark: Mark

  var body: some View {
    mark.foregroundStyle(Palette.muted)
      .frame(width: 20, height: 20)
      .background(Palette.panelLight, in: .circle)
      .padding(.top, 2)
  }
}

extension GithubRun {
  var heading: String { title.isEmpty ? workflow : title }

  var trigger: String { event.replacingOccurrences(of: "_", with: " ") }
}
