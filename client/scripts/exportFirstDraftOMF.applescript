on chooseComboValue(premiereProcess, comboBox, expectedValue)
    tell application "System Events"
        tell premiereProcess
            if (value of comboBox as text) is not expectedValue then
                perform action "AXPress" of comboBox
                delay 0.15
                keystroke expectedValue
                key code 36
                delay 0.2
            end if
            if (value of comboBox as text) is not expectedValue then ¬
                error "Premiere did not select OMF setting: " & expectedValue
        end tell
    end tell
end chooseComboValue

on findWherePopup(uiContainer)
    tell application "System Events"
        repeat with uiItem in entire contents of uiContainer
            try
                if (value of attribute "AXRole" of uiItem as text) is ¬
                        "AXPopUpButton" then
                    set itemDescription to ""
                    try
                        set itemDescription to description of uiItem as text
                    end try
                    if itemDescription is "Where:" then return contents of uiItem
                end if
            end try
        end repeat
    end tell
    error "Premiere's OMF destination control is unavailable."
end findWherePopup

on lastPathComponent(posixPath)
    set oldDelimiters to AppleScript's text item delimiters
    set AppleScript's text item delimiters to "/"
    set pathParts to text items of posixPath
    set folderName to item -1 of pathParts
    if folderName is "" and (count of pathParts) > 1 then set folderName to item -2 of pathParts
    set AppleScript's text item delimiters to oldDelimiters
    return folderName
end lastPathComponent

on navigateSavePanel(premiereProcess, saveWindow, outputFolder, outputFileName)
    tell application "System Events"
        tell premiereProcess
            perform action "AXRaise" of saveWindow

            -- The macOS 26 save panel still focuses its Save As field, but no
            -- longer exposes that field's AXIdentifier to AppleScript. Enter
            -- the filename through the focused control instead of depending
            -- on the former saveAsNameTextField identifier.
            keystroke "a" using {command down}
            keystroke outputFileName

            set expectedFolderName to my lastPathComponent(outputFolder)
            try
                set currentWherePopup to my findWherePopup(saveWindow)
                if (value of currentWherePopup as text) is expectedFolderName then ¬
                    return
            end try

            key code 5 using {command down, shift down} -- Command-Shift-G

            repeat with attempt from 1 to 100
                if exists sheet 1 of saveWindow then exit repeat
                delay 0.1
            end repeat
            if not (exists sheet 1 of saveWindow) then ¬
                error "Premiere did not open the macOS Go to Folder sheet."

            -- Go to Folder always focuses its path editor. macOS 26 changed
            -- that editor's accessibility role, so searching for AXTextField
            -- is no longer reliable. Type into the focused editor and submit
            -- it directly instead.
            keystroke "a" using {command down}
            keystroke outputFolder
            key code 36

            repeat with attempt from 1 to 200
                if not (exists sheet 1 of saveWindow) then exit repeat
                delay 0.1
            end repeat
            if exists sheet 1 of saveWindow then ¬
                error "macOS did not finish navigating to the OMF output folder."

            set wherePopup to my findWherePopup(saveWindow)
            if (value of wherePopup as text) is not expectedFolderName then ¬
                error "OMF destination verification failed. Expected " & ¬
                    expectedFolderName & ", found " & (value of wherePopup as text) & "."
        end tell
    end tell
end navigateSavePanel

on outputFileExists(outputPath)
    tell application "System Events" to return exists disk item outputPath
end outputFileExists

on findPremiereProcess()
    tell application "System Events"
        set premiereProcesses to every application process whose name starts with ¬
            "Adobe Premiere Pro"
        if (count of premiereProcesses) is 0 then ¬
            error "Adobe Premiere Pro is not running."

        -- Premiere Pro and Premiere Pro (Beta) can be open together. CEP is
        -- installed in the release build, so never let an arbitrary process
        -- ordering send the native OMF dialog to Beta. Prefer the frontmost
        -- release process, then any release process, and only use the old
        -- first-process fallback if macOS does not expose bundle identifiers.
        repeat with premiereCandidate in premiereProcesses
            try
                set candidateBundleId to bundle identifier of premiereCandidate as text
                if candidateBundleId does not contain "PremiereProBeta" and ¬
                        frontmost of premiereCandidate is true then ¬
                    return contents of premiereCandidate
            end try
        end repeat
        repeat with premiereCandidate in premiereProcesses
            try
                set candidateBundleId to bundle identifier of premiereCandidate as text
                if candidateBundleId does not contain "PremiereProBeta" then ¬
                    return contents of premiereCandidate
            end try
        end repeat
        return item 1 of premiereProcesses
    end tell
end findPremiereProcess

on run argv
    if (count of argv) is less than 4 then ¬
        error "Missing OMF title, folder, filename, or output path."
    set omfTitle to item 1 of argv
    set outputFolder to item 2 of argv
    set outputFileName to item 3 of argv
    set outputPath to item 4 of argv
    set currentStage to "locating Premiere Pro"

    tell application "System Events"
        set premiereProcess to my findPremiereProcess()

        tell premiereProcess
            set frontmost to true
            try
                set currentStage to "opening File > Export > OMF"
                click menu item "OMF..." of menu "Export" of menu item "Export" of ¬
                    menu "File" of menu bar item "File" of menu bar 1

                repeat with attempt from 1 to 200
                    if exists UI element "OMF Export Settings" then exit repeat
                    delay 0.1
                end repeat
                if not (exists UI element "OMF Export Settings") then ¬
                    error "Timed out waiting for Premiere's OMF Export Settings dialog."

                set currentStage to "configuring OMF export settings"
                tell UI element "OMF Export Settings"
                    set value of text field 1 to omfTitle
                    my chooseComboValue(premiereProcess, combo box 1, "48000")
                    my chooseComboValue(premiereProcess, combo box 2, "16")
                    my chooseComboValue(premiereProcess, combo box 3, "Separate Audio")
                    my chooseComboValue(premiereProcess, combo box 4, "AIFF")
                    my chooseComboValue(premiereProcess, combo box 5, ¬
                        "Copy Complete Audio Files")
                    if value of checkbox 1 is 0 then click checkbox 1
                    perform action "AXPress" of (first button whose description is "OK")
                end tell

                set currentStage to "waiting for the OMF save dialog"
                repeat with attempt from 1 to 300
                    if exists window "Save Sequence As OMF" then exit repeat
                    delay 0.1
                end repeat
                if not (exists window "Save Sequence As OMF") then ¬
                    error "Timed out waiting for Premiere's OMF save dialog."

                set saveWindow to window "Save Sequence As OMF"
                set currentStage to "navigating the OMF save destination"
                my navigateSavePanel(premiereProcess, saveWindow, outputFolder, ¬
                    outputFileName)

                set currentStage to "submitting the OMF save dialog"
                -- Save is the default action in NSSavePanel. Return is more
                -- stable across macOS releases than another AXIdentifier or
                -- button-label lookup.
                key code 36

                repeat with attempt from 1 to 100
                    if not (exists window "Save Sequence As OMF") then exit repeat
                    delay 0.1
                end repeat
                if exists window "Save Sequence As OMF" then ¬
                    error "Premiere did not submit the OMF save dialog."

                -- Copy Complete Audio Files can generate many large AIFFs for
                -- 16-channel poly-WAV recordings. An OMF container may appear
                -- before Premiere has finished writing its companion media,
                -- so wait for the native progress window to close as well as
                -- for the requested output to exist.
                set currentStage to "waiting for Premiere to write the OMF media"
                repeat with attempt from 1 to 27000
                    set exportStillRunning to (exists window ¬
                        "Export Media Files to OMF folder") or (exists window ¬
                        ("Encoding " & omfTitle))
                    if (not exportStillRunning) and my outputFileExists(outputPath) then ¬
                        exit repeat
                    delay 0.1
                end repeat
                if (exists window "Export Media Files to OMF folder") or ¬
                        (exists window ("Encoding " & omfTitle)) then ¬
                    error "Premiere did not finish the native OMF export within 45 minutes."
                if not my outputFileExists(outputPath) then ¬
                    error "Premiere did not create the native OMF output."
            on error errorMessage number errorNumber
                try
                    if exists UI element "OMF Export Settings" then
                        tell UI element "OMF Export Settings" to perform action "AXPress" of ¬
                            (first button whose description is "Cancel")
                    end if
                end try
                try
                    if exists window "Save Sequence As OMF" then key code 53
                end try
                if errorMessage is "" then set errorMessage to ¬
                    "System Events returned error " & errorNumber
                error "OMF automation failed while " & currentStage & ": " & ¬
                    errorMessage number errorNumber
            end try
        end tell
    end tell

    return outputPath
end run
