-- macOS 26 ignores "set frontmost to true" on another process, so the helper
-- can run its whole dialog sequence while Premiere sits in the background and
-- every keystroke lands in whatever app the user left in front. Activating by
-- bundle identifier still works, and nothing may be typed until it has.
on activatePremiere(premiereProcess)
    set bundleId to ""
    try
        set bundleId to bundle identifier of premiereProcess as text
    end try
    if bundleId is not "" then
        try
            with timeout of 20 seconds
                tell application id bundleId to activate
            end timeout
        end try
    end if
    tell application "System Events"
        tell premiereProcess
            try
                set frontmost to true
            end try
        end tell
    end tell
    return my premiereIsFront(premiereProcess, 100)
end activatePremiere

on premiereIsFront(premiereProcess, maxTicks)
    tell application "System Events"
        repeat with attempt from 1 to maxTicks
            try
                if frontmost of premiereProcess is true then return true
            end try
            delay 0.1
        end repeat
    end tell
    return false
end premiereIsFront

on requireFront(premiereProcess)
    if my premiereIsFront(premiereProcess, 1) then return
    if my activatePremiere(premiereProcess) then return
    error "Premiere Pro is not the front application, so macOS would send the " & ¬
        "OMF keystrokes to another app. Click the Premiere window and run the export again."
end requireFront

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

-- macOS 26 hides most of the save panel's accessibility attributes, so the
-- "Where:" popup is often unreadable. Report an empty value in that case
-- rather than failing: the export is still confirmed by the OMF file landing
-- at the requested path.
on wherePopupValue(uiContainer)
    tell application "System Events"
        repeat with uiItem in entire contents of uiContainer
            try
                if (value of attribute "AXRole" of uiItem as text) is ¬
                        "AXPopUpButton" then
                    set itemDescription to ""
                    try
                        set itemDescription to description of uiItem as text
                    end try
                    if itemDescription is "Where:" then return value of uiItem as text
                end if
            end try
        end repeat
    end tell
    return ""
end wherePopupValue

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
    my requireFront(premiereProcess)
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
            if my wherePopupValue(saveWindow) is expectedFolderName then return

            -- macOS 26 drops "key code 5" when it carries modifiers; the
            -- keystroke form of Command-Shift-G still opens Go to Folder.
            keystroke "g" using {command down, shift down}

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

            set actualFolderName to my wherePopupValue(saveWindow)
            if actualFolderName is not "" and actualFolderName is not expectedFolderName then ¬
                error "OMF destination verification failed. Expected " & ¬
                    expectedFolderName & ", found " & actualFolderName & "."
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

-- CEP only reliably delivers osascript's first stderr chunk, which is the
-- "script:offset:offset:" prefix, so the panel used to report a failure with
-- no reason attached. Leave the reason in a file the panel can read instead.
on reportFailure(errorPath, errorText)
    if errorPath is "" then return
    try
        do shell script "printf '%s' " & quoted form of errorText & " > " & ¬
            quoted form of errorPath
    end try
end reportFailure

on run argv
    if (count of argv) is less than 4 then ¬
        error "Missing OMF title, folder, filename, or output path."
    set omfTitle to item 1 of argv
    set outputFolder to item 2 of argv
    set outputFileName to item 3 of argv
    set outputPath to item 4 of argv
    set errorPath to ""
    if (count of argv) is greater than 4 then set errorPath to item 5 of argv
    if errorPath is not "" then
        try
            do shell script "rm -f " & quoted form of errorPath
        end try
    end if
    set currentStage to "locating Premiere Pro"

    tell application "System Events"
        set premiereProcess to my findPremiereProcess()
    end tell

    set currentStage to "bringing Premiere Pro to the front"
    if not my activatePremiere(premiereProcess) then
        set activationError to "macOS would not bring Premiere Pro to the front, " & ¬
            "so the OMF dialog could not be driven safely. Click the Premiere " & ¬
            "window and run the export again."
        my reportFailure(errorPath, activationError)
        error activationError
    end if

    tell application "System Events"
        tell premiereProcess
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
                my requireFront(premiereProcess)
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
                my requireFront(premiereProcess)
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
                    if exists window "Save Sequence As OMF" then
                        try
                            my requireFront(premiereProcess)
                        end try
                        key code 53
                    end if
                end try
                if errorMessage is "" then set errorMessage to ¬
                    "System Events returned error " & errorNumber
                set failureText to "OMF automation failed while " & currentStage & ¬
                    ": " & errorMessage
                my reportFailure(errorPath, failureText)
                error failureText number errorNumber
            end try
        end tell
    end tell

    return outputPath
end run
