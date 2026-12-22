public enum PageProblem: Equatable, Sendable {
  case unopened(String)
  case ended(PageEnd)
  case hung

  public var title: String {
    switch self {
    case .unopened: "Can't open the page"
    case .ended: "This page stopped working"
    case .hung: "This page isn't responding"
    }
  }

  public var line: String {
    switch self {
    case .unopened(let reason): reason
    case .ended(let end): end.line
    case .hung: "Wait for it to finish, or reload it and lose what you entered."
    }
  }

  public var action: String {
    if case .unopened = self { "Try again" } else { "Reload" }
  }
}

// oxlint-disable-next-line visor/comments -- the numbers are Chromium's own cef_termination_status_t
/// How Chromium says a page's process ended, by the numbers of its `cef_termination_status_t`. On the Mac it reports a
/// page that filled its memory as crashed, with the same exit code as any other crash.
public enum PageEnd: Int32, Sendable {
  case quit
  case killed
  case crashed
  case outOfMemory
  case neverStarted

  public init(status: Int32) {
    self = PageEnd(rawValue: status) ?? .quit
  }

  var line: String {
    switch self {
    case .quit: "It quit unexpectedly."
    case .killed: "Something outside the page ended it. macOS does this when memory runs low."
    case .crashed: "It crashed or ran out of memory."
    case .outOfMemory: "It ran out of memory."
    case .neverStarted: "Chromium couldn't start it."
    }
  }
}
