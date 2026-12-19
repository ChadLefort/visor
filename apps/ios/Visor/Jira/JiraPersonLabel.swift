import SwiftUI
import VisorKit

struct JiraPersonLabel: View {
  let person: JiraPerson?
  var size: CGFloat = 22

  var body: some View {
    if let person {
      HStack(spacing: 6) {
        PersonPhoto(name: person.name, photo: person.avatar, source: .jira, size: size)
        Text(person.name).foregroundStyle(Palette.text)
      }
    } else {
      Text("Unassigned").foregroundStyle(Palette.dim)
    }
  }
}
