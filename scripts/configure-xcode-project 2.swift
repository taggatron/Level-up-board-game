#!/usr/bin/env swift
import Foundation

// Idempotently ensures PrivacyInfo.xcprivacy is bundled in App.xcodeproj Resources,
// aligns MARKETING_VERSION to 1.0.0, sets iOS 16+ Universal (iPhone + iPad),
// sets modern Apple Development signing identity, and removes stale COCOAPODS debug flag.

let scriptURL = URL(fileURLWithPath: CommandLine.arguments[0]).standardizedFileURL
let projectRoot = scriptURL.deletingLastPathComponent().deletingLastPathComponent()
let pbxprojURL = projectRoot.appendingPathComponent("ios/App/App.xcodeproj/project.pbxproj")

var content = try String(contentsOf: pbxprojURL, encoding: .utf8)

let buildFileID = "A1B2C3D42F00200100000001"
let fileRefID = "A1B2C3D42F00200200000002"

if !content.contains("PrivacyInfo.xcprivacy") {
    let buildFileAnchor = "/* Begin PBXBuildFile section */\n"
    let buildFileLine = "\t\t\(buildFileID) /* PrivacyInfo.xcprivacy in Resources */ = {isa = PBXBuildFile; fileRef = \(fileRefID) /* PrivacyInfo.xcprivacy */; };\n"
    guard content.contains(buildFileAnchor) else {
        fputs("ERROR: PBXBuildFile section not found\n", stderr)
        exit(1)
    }
    content = content.replacingOccurrences(of: buildFileAnchor, with: buildFileAnchor + buildFileLine)

    let fileRefAnchor = "/* Begin PBXFileReference section */\n"
    let fileRefLine = "\t\t\(fileRefID) /* PrivacyInfo.xcprivacy */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = PrivacyInfo.xcprivacy; sourceTree = \"<group>\"; };\n"
    guard content.contains(fileRefAnchor) else {
        fputs("ERROR: PBXFileReference section not found\n", stderr)
        exit(1)
    }
    content = content.replacingOccurrences(of: fileRefAnchor, with: fileRefAnchor + fileRefLine)

    let appGroupAnchor = "\t\t\t\t504EC3131FED79650016851F /* Info.plist */,\n"
    let appGroupAddition = "\t\t\t\t\(fileRefID) /* PrivacyInfo.xcprivacy */,\n"
    guard content.contains(appGroupAnchor) else {
        fputs("ERROR: App PBXGroup Info.plist anchor not found\n", stderr)
        exit(1)
    }
    content = content.replacingOccurrences(of: appGroupAnchor, with: appGroupAnchor + appGroupAddition)

    let resourcesAnchor = "\t\t\t\t2FAD9763203C412B000D30F8 /* config.xml in Resources */,\n"
    let resourcesAddition = "\t\t\t\t\(buildFileID) /* PrivacyInfo.xcprivacy in Resources */,\n"
    guard content.contains(resourcesAnchor) else {
        fputs("ERROR: PBXResourcesBuildPhase anchor not found\n", stderr)
        exit(1)
    }
    content = content.replacingOccurrences(of: resourcesAnchor, with: resourcesAnchor + resourcesAddition)
}

content = content.replacingOccurrences(of: "MARKETING_VERSION = 1.0;", with: "MARKETING_VERSION = 1.0.0;")
content = content.replacingOccurrences(
    of: "OTHER_SWIFT_FLAGS = \"$(inherited) \\\"-D\\\" \\\"COCOAPODS\\\" \\\"-DDEBUG\\\"\";",
    with: "OTHER_SWIFT_FLAGS = \"$(inherited) \\\"-DDEBUG\\\"\";"
)
content = content.replacingOccurrences(
    of: "CODE_SIGN_IDENTITY = \"iPhone Developer\";",
    with: "CODE_SIGN_IDENTITY = \"Apple Development\";"
)

// Ensure IPHONEOS_DEPLOYMENT_TARGET >= 16.0
let deployRegex = try NSRegularExpression(pattern: "IPHONEOS_DEPLOYMENT_TARGET = 1[0-5]\\.[0-9]+;")
content = deployRegex.stringByReplacingMatches(
    in: content,
    range: NSRange(content.startIndex..., in: content),
    withTemplate: "IPHONEOS_DEPLOYMENT_TARGET = 16.0;"
)

// Ensure TARGETED_DEVICE_FAMILY = "1,2" in target buildSettings
let targetFamilyRegex = try NSRegularExpression(pattern: "TARGETED_DEVICE_FAMILY = \"?[12]\"?;")
content = targetFamilyRegex.stringByReplacingMatches(
    in: content,
    range: NSRange(content.startIndex..., in: content),
    withTemplate: "TARGETED_DEVICE_FAMILY = \"1,2\";"
)

if !content.contains("TARGETED_DEVICE_FAMILY = \"1,2\";") {
    content = content.replacingOccurrences(
        of: "PRODUCT_BUNDLE_IDENTIFIER = com.tieredtactics.app;",
        with: "PRODUCT_BUNDLE_IDENTIFIER = com.tieredtactics.app;\n\t\t\t\tTARGETED_DEVICE_FAMILY = \"1,2\";"
    )
}

try content.write(to: pbxprojURL, atomically: true, encoding: .utf8)
print("Configured \(pbxprojURL.path) successfully.")
