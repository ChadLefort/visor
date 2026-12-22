import VisorKit

enum NeedGroups {
  static let all: [(title: String, kinds: [NeedKind])] = [
    ("Waiting on approval", [.approval]),
    ("Blocked", [.blocked]),
    ("Questions", [.question]),
    ("Coming up", [.event, .todo]),
    ("Everything else", [.review, .completed, .other]),
  ]
}
