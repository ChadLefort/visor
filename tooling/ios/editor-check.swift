import AppKit
import ApplicationServices

// The Mac bench's editor check asks the script that launched it for what the app can't do itself: SwiftUI builds its
// accessibility elements for a client in another process, so lookups and presses happen here.
//
//   editor-check find|press <pid> <name> <minX> <maxX> <top> <bottom>
//     The frame (screen points, top-left origin) of the first control whose title, description or help is <name>,
//     with its left edge between minX and maxX and its middle between top and bottom; press also presses it.
//   editor-check front            The process id of the frontmost app.
//   editor-check restore <pid>    Brings that app to the front again.

func attribute(_ element: AXUIElement, _ name: String) -> AnyObject? {
  var value: AnyObject?

  return AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success ? value : nil
}

func text(_ element: AXUIElement, _ name: String) -> String {
  (attribute(element, name) as? String) ?? ""
}

func frame(_ element: AXUIElement) -> CGRect {
  var origin = CGPoint.zero
  var size = CGSize.zero

  if let value = attribute(element, kAXPositionAttribute) {
    AXValueGetValue(value as! AXValue, .cgPoint, &origin)
  }
  if let value = attribute(element, kAXSizeAttribute) {
    AXValueGetValue(value as! AXValue, .cgSize, &size)
  }

  return CGRect(origin: origin, size: size)
}

let roles: Set<String> = [
  "AXButton", "AXRadioButton", "AXCell", "AXRow", "AXStaticText", "AXGroup",
]

func find(pid: pid_t, name: String, xs: ClosedRange<Double>, ys: ClosedRange<Double>, press: Bool)
  -> CGRect?
{
  var queue = [AXUIElementCreateApplication(pid)]
  var at = 0

  while at < queue.count, at < 60000 {
    let element = queue[at]
    at += 1

    let role = text(element, kAXRoleAttribute)

    if role == "AXMenuBar" { continue }

    if roles.contains(role) {
      let names = [kAXTitleAttribute, kAXDescriptionAttribute, kAXHelpAttribute].map {
        text(element, $0)
      }
      let shown = frame(element)

      if names.contains(name) || names.contains(name + ", directory"), xs.contains(shown.minX),
        ys.contains(shown.midY),
        shown.width >= 4, shown.height >= 4,
        !press || AXUIElementPerformAction(element, kAXPressAction as CFString) == .success
      {
        return shown
      }
    }

    queue.append(contentsOf: (attribute(element, kAXChildrenAttribute) as? [AXUIElement]) ?? [])
  }

  return nil
}

let arguments = CommandLine.arguments

switch arguments.dropFirst().first {
case "front":
  print(NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0)
case "restore":
  if let pid = Int32(arguments[2]) { NSRunningApplication(processIdentifier: pid)?.activate() }
case "find", "press":
  let numbers = arguments[4...7].compactMap(Double.init)

  guard let pid = Int32(arguments[2]), numbers.count == 4,
    let found = find(
      pid: pid, name: arguments[3], xs: numbers[0]...numbers[1], ys: numbers[2]...numbers[3],
      press: arguments[1] == "press")
  else { exit(1) }

  print("\(found.minX) \(found.minY) \(found.width) \(found.height)")
default:
  exit(2)
}
