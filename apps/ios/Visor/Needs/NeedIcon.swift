import SwiftUI
import VisorKit

struct NeedIcon: View {
  let kind: NeedKind
  var mark: NeedMark?
  var calendar: CalendarMark?
  var role: ColorRole

  init(row: NeedRow) {
    kind = row.need
    mark = row.needMark
    calendar = row.calendar
    role = row.needMark == nil ? row.need.role : NeedIcon.role(state: row.needState)
  }

  init(dismissal: NeedDismissal) {
    kind = dismissal.need
    mark = dismissal.needMark
    role = .muted
  }

  var body: some View {
    Group {
      if let brand = mark?.brand {
        brand.image.renderingMode(.template).resizable().scaledToFit().frame(width: 15, height: 15)
      } else {
        Image(systemName: calendar?.icon.symbol ?? mark?.symbol ?? kind.symbol).font(.system(size: 15, weight: .medium))
      }
    }
    .foregroundStyle(calendar.map { Palette.calendar($0.tint) } ?? SurfaceColors.theme(role))
    .frame(width: 20, height: 20)
  }

  private static func role(state: String?) -> ColorRole {
    switch state {
    case "ready-to-merge", "ready-for-qa": .accent
    case "merge-blocked", "failing": .danger
    case "upcoming": .info
    default: .attention
    }
  }
}

nonisolated extension NeedMark {
  var brand: BrandMark? {
    switch self {
    case .github: .github
    case .jira: .jira
    case .google: .google
    case .home, .calendar, .todo, .model, .server: nil
    }
  }

  var symbol: String? {
    switch self {
    case .home: "house"
    case .calendar: "calendar"
    case .todo: "checkmark.square"
    case .model: "cpu"
    case .server: "server.rack"
    case .github, .jira, .google: nil
    }
  }
}
