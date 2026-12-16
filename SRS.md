# Luminar Canvas 
## Software Requirements Specification

**Document 1: Requirements Engineering**

We will develop this as a formal engineering document, using the structure and discipline of ISO/IEC/IEEE 29148 requirements engineering, with a conventional IEEE-style SRS organization.

The SRS will be our primary requirements baseline. The design document, architecture, implementation plan and test specifications will follow it.

## 1\. Document control

**Document identification** (Draft 0.1)

| Field | Value |
|--------|--------|
| Project | Luminar Canvas |
| Document | Software Requirements Specification |
| Version | 0.1 |
| Date | 16 December 2026 |
| Author | Sree |
| Status | Requirements discovery and baseline preparation |
| Primary platform | Desktop application |
| Operating model | Local-first |
| Primary language | Python (proposed) |
| Interface framework | PySide6 (proposed) |

---

**Reference standard\:** ISO/IEC/IEEE 29148 requirements engineering principles and IEEE-style SRS structure.

### 1.1 Purpose

This document defines the functional and non-functional requirements of Luminar Canvas.

It establishes\:

- What the application must accomplish.
- How users interact with its features.
- What information the application must preserve.
- How its different modules interact.
- What performance, reliability and usability properties are expected.
- Which capabilities are essential, optional or intended for future development.

### 1.2 Scope

Luminar Canvas is a local-first creative document environment combining\:

1. PDF editing and document annotation.
2. A flexible, layer-based document canvas.
3. Handwriting, digital ink and drawing.
4. Code and Jupyter Notebook integration.
5. LaTeX equation and document rendering.
6. Image manipulation and vector graphics.
7. Smart connectors, diagrams and annotation objects.
8. Personalized handwriting generation.
9. Intelligent drawing assistance.
10. Optional local AI models and intelligent objects.
11. User-created creative tools and reusable assets.
12. Local document storage and export.

The application is not intended to be restricted to conventional PDF editing or digital painting. Its purpose is to provide a unified environment in which documents, mathematical expressions, code, handwriting, diagrams and visual assets can coexist as independently editable elements.

fileciteturn1file0

### 1.3 Product objectives

The primary objectives are\:

- Provide a smooth document-editing experience.
- Preserve the editability of imported and newly created content wherever technically possible.
- Allow users to freely arrange objects on pages.
- Separate original document content from user-created modifications.
- Provide flexible handwriting and drawing capabilities.
- Support academic and technical workflows.
- Operate without mandatory cloud services or external API dependencies.
- Keep optional AI functionality under user control.
- Support reusable and customizable creative components.
- Provide a foundation for future research into resource-efficient AI.

### 1.4 Definitions and terminology

| Term | Definition |
|--------|--------|
| Canvas | The workspace on which pages and objects are arranged. |
| Document | A collection of pages and associated content. |
| Layer | An independently manageable group of document elements. |
| Object | An independently selectable element placed on a page. |
| Annotation | Additional information placed over or associated with content. |
| Ink | Digital representation of handwritten strokes. |
| Smart Connector | A visual connection between annotation nodes or document objects. |
| SVG | Scalable Vector Graphics format. |
| LaTeX | Mathematical and technical typesetting language. |
| Local-first | The application primarily stores and processes information locally. |
| AI module | An optional intelligent component used for a particular task. |
| Training | The process of adapting a model using user-provided information. |
| Freeze | Preserve a trained model for subsequent inference without continued training. |

---

# 2\. Overall description

## 2.1 Product perspective

Luminar Canvas shall operate as an integrated desktop application.

Its architecture shall consist of a central document engine and multiple specialized feature modules.

The central engine shall manage\:

- Documents and pages.
- Objects and their positions.
- Layers.
- Selection and manipulation.
- Document persistence.
- Undo and redo.
- Rendering.
- Import and export.

Specialized modules shall provide additional functionality without requiring each module to implement an independent document system.

## 2.2 Product philosophy

The following principles govern the entire application.

**P-01 — Editability**

Content should remain editable rather than being unnecessarily converted into flattened images.

**P-02 — Creative freedom**

Users should control the positioning, dimensions, appearance and arrangement of objects.

**P-03 — Preservation**

Original imported content should remain protected from unintended modifications.

**P-04 — Modularity**

Users should be able to use individual tools without enabling unrelated features.

**P-05 — Local control**

The application should function without mandatory cloud accounts, API keys or subscription-dependent services.

**P-06 — Optional intelligence**

AI should assist the user rather than control the creative process.

**P-07 — Contextual interface**

Tools should appear according to the currently selected object or activity.

**P-08 — Performance**

Routine editing operations should feel immediate and should not trigger unnecessary computationally expensive processes.

## 2.3 User classes

| User class | Description |
|--------|--------|
| General user | Creates, edits and organizes documents. |
| Student | Creates academic notes, mathematical documents and programming notes. |
| Digital artist | Uses drawing, brushes, images and vector tools. |
| Developer | Works with code blocks, notebooks and technical documents. |
| Advanced user | Creates custom tools, assets and specialized configurations. |
| AI experimenter | Trains, configures and evaluates local AI modules. |

## 2.4 Operating environment

The initial target is a desktop environment.

Proposed development environment\:

- Python.
- PySide6.
- PyMuPDF.
- nbformat.
- SVG-compatible rendering.
- A mathematical typesetting engine.
- Local filesystem storage.

These are preliminary technology choices, not final architectural requirements.

## 2.5 General operating assumptions

- The user has access to a local filesystem.
- The application can operate without an internet connection.
- Optional external resources may be imported manually.
- Hardware capabilities differ between users.
- AI training and inference performance will depend on available hardware.
- Some imported documents may not contain recoverable editable source content.

---

# 3\. Functional requirements

This is the most important section of the SRS.

Every requirement receives a unique identifier so that it can later be connected to design decisions, implementation tasks and test cases.

Priority definitions\:

- **P0\:** Foundational or essential.
- **P1\:** Important core functionality.
- **P2\:** Advanced functionality.
- **P3\:** Experimental or long-term capability.

## 3.1 Document management system

(P0 — Foundation)

**FR-DOC-001 — Document creation**

The system shall allow users to create new documents.

**FR-DOC-002 — Document opening**

The system shall allow users to open existing supported documents.

**FR-DOC-003 — Document saving**

The system shall allow users to save documents to a user-selected local location.

**FR-DOC-004 — Automatic saving**

The system should support automatic saving to reduce accidental data loss.

**FR-DOC-005 — Document reopening**

The system shall restore previously saved documents with their editable objects, properties and arrangements intact.

**FR-DOC-006 — Document export**

The system shall support exporting completed documents into PDF format.

**FR-DOC-007 — Document metadata**

The system should maintain document metadata, including page information and relevant object properties.

**FR-DOC-008 — Version recovery**

The system should provide a mechanism for recovering previous document states.

## 3.2 PDF editing

(P0 — Foundation)

**FR-PDF-001 — PDF import**

The system shall allow users to import existing PDF documents.

**FR-PDF-002 — PDF rendering**

The system shall render imported PDF pages for viewing and editing.

**FR-PDF-003 — Original content preservation**

Imported PDF content shall be preserved independently of newly added annotations.

**FR-PDF-004 — Text annotations**

The system shall allow users to place editable text over PDF pages.

**FR-PDF-005 — Handwritten annotations**

The system shall support handwritten annotations.

**FR-PDF-006 — Highlighting**

The system shall allow users to highlight selected content or manually defined regions.

**FR-PDF-007 — Underlining**

The system shall support underlining document content.

**FR-PDF-008 — Drawing**

The system shall allow users to draw directly over PDF pages.

**FR-PDF-009 — Image insertion**

The system shall allow users to insert images into PDF documents.

**FR-PDF-010 — Object insertion**

The system shall support inserting diagrams, SVGs, mathematical expressions and other supported objects.

**FR-PDF-011 — Page insertion**

The system shall allow users to insert new pages into existing documents.

**FR-PDF-012 — Page removal**

The system shall allow users to remove selected pages.

**FR-PDF-013 — Page rearrangement**

The system shall allow users to rearrange page order.

**FR-PDF-014 — Page numbering**

The system should support automatic page numbering.

**FR-PDF-015 — Undo and redo**

The system shall provide undo and redo for supported editing operations.

**FR-PDF-016 — Tool visibility**

The system shall allow individual editing tools to be enabled or disabled.

**FR-PDF-017 — Scanned documents**

The system should support scanned PDF documents. OCR may be used where text extraction is necessary.

## 3.3 Layer-based editing

(P0 — Foundation)

**FR-LYR-001 — Independent layers**

The document engine shall support multiple independently manageable layers.

**FR-LYR-002 — Original PDF layer**

The original imported PDF content shall be preservable as a protected layer.

**FR-LYR-003 — Editable content layers**

The system shall support separate layers for\:

- Text and typed notes.
- Code and HTML content.
- Handwritten annotations.
- Images and diagrams.
- Vector graphics.
- Page numbering and other metadata.

**FR-LYR-004 — Layer selection**

Users shall be able to select individual layers.

**FR-LYR-005 — Layer visibility**

Users shall be able to show or hide layers.

**FR-LYR-006 — Layer locking**

Users shall be able to lock layers against unintended modification.

**FR-LYR-007 — Layer movement**

Users shall be able to move layers or their associated content.

**FR-LYR-008 — Layer editing**

Users shall be able to modify editable layers independently.

**FR-LYR-009 — Layer preservation**

Layer relationships and properties shall be retained when saving and reopening a project.

## 3.4 Canvas and object manipulation

(P0 — Foundation)

**FR-CAN-001 — Flexible canvas**

The system shall provide a workspace for placing and manipulating document objects.

**FR-CAN-002 — Independent objects**

Supported content shall be represented as independently selectable objects wherever possible.

**FR-CAN-003 — Object movement**

Users shall be able to move objects freely.

**FR-CAN-004 — Object resizing**

Users shall be able to resize objects independently.

**FR-CAN-005 — Object positioning**

Users shall be able to position objects at different locations on a page.

**FR-CAN-006 — Object rotation**

The system should support object rotation where appropriate.

**FR-CAN-007 — Independent dimensions**

Objects shall maintain their own dimensions and properties.

**FR-CAN-008 — Aspect ratio**

Users shall be able to preserve or adjust object aspect ratios.

**FR-CAN-009 — Page dimensions**

Users shall be able to change document page dimensions.

**FR-CAN-010 — Page orientation**

The system shall support portrait and landscape layouts.

**FR-CAN-011 — Multiple objects**

Users shall be able to place multiple text, code, image, equation and annotation objects on a single page.

**FR-CAN-012 — Object preservation**

Resizing or repositioning an object shall not unnecessarily flatten it into an image.

**FR-CAN-013 — Selection**

The system shall support selecting individual objects and multiple objects.

**FR-CAN-014 — Contextual tools**

The interface shall display relevant editing tools based on the selected object type.

---

## 3.5 Code and document integration

(P0 — Core academic functionality)

**FR-CODE-001 — Code import**

The system shall allow users to import code snippets and supported code files.

**FR-CODE-002 — Jupyter Notebook import**

The system shall support importing `.ipynb` files.

**FR-CODE-003 — Code cell rendering**

The system shall display notebook code cells as structured document objects.

**FR-CODE-004 — Output rendering**

The system shall display notebook outputs associated with their corresponding code cells.

**FR-CODE-005 — Source preservation**

The system shall preserve the original code content.

**FR-CODE-006 — Code editing**

Users shall be able to edit imported or manually created code blocks.

**FR-CODE-007 — Code copying**

Users shall be able to copy code content to the clipboard.

**FR-CODE-008 — Syntax highlighting**

The system should support syntax highlighting for recognized programming languages.

**FR-CODE-009 — Language identification**

Code blocks shall display their programming language when known.

**FR-CODE-010 — Source identification**

The system should identify the origin of code content, such as\:

- Imported Jupyter Notebook.
- Imported source file.
- Manually written code.
- Other supported imported content.

**FR-CODE-011 — Code positioning**

Users shall be able to move and reposition code blocks.

**FR-CODE-012 — Code resizing**

Users shall be able to resize code blocks independently.

**FR-CODE-013 — Line numbers**

The system should support optional line numbers.

**FR-CODE-014 — Output copying**

Users shall be able to select and copy text-based code outputs.

**FR-CODE-015 — Formatting preservation**

The system shall preserve code formatting when exporting supported content.

**FR-CODE-016 — Independent note area**

Users shall be able to place notes alongside imported code and notebook outputs.

**FR-CODE-017 — Multiple code blocks**

Users shall be able to place multiple code blocks on a page.

**FR-CODE-018 — HTML import**

The system shall support importing HTML content and rendering it as document objects.

**FR-CODE-019 — Editable notebook representation**

The system shall not replace an imported notebook's structured code and text with a single flattened screenshot.

**FR-CODE-020 — Execution separation**

The distinction between displaying imported notebook outputs and executing notebook code shall be maintained. Code execution is a separate capability requiring its own security and runtime requirements.

## 3.6 LaTeX Studio

(P1 — Core mathematical functionality)

The LaTeX subsystem shall provide two separate operating modes.

### 3.6.1 Short LaTeX Annotation

**FR-LTX-001 — Equation input**

Users shall be able to type or paste individual LaTeX expressions.

**FR-LTX-002 — Equation analysis**

The system shall process the supplied LaTeX expression and identify rendering errors.

**FR-LTX-003 — Equation rendering**

The system shall render valid expressions into scalable vector representations.

**FR-LTX-004 — SVG output**

The system shall generate an SVG-based representation of the rendered expression.

**FR-LTX-005 — Source preservation**

The original LaTeX source shall remain associated with the rendered equation.

**FR-LTX-006 — Equation insertion**

Users shall be able to insert rendered equations anywhere on a page.

**FR-LTX-007 — Equation repositioning**

Users shall be able to move equations independently.

**FR-LTX-008 — Equation resizing**

Users shall be able to resize equations.

**FR-LTX-009 — Equation colour**

Users shall be able to customize equation colour independently of its LaTeX source.

**FR-LTX-010 — Background customization**

Users shall be able to select\:

- Transparent background.
- Solid-colour background.
- Custom background colour.

**FR-LTX-011 — Contrast**

The system should provide background and colour controls that allow equations to remain visible against different document backgrounds.

**FR-LTX-012 — Padding**

Users shall be able to adjust the space around an equation.

**FR-LTX-013 — Optional frame**

Users shall be able to enable or disable a frame around an equation.

**FR-LTX-014 — Frame customization**

Users shall be able to configure frame colour, thickness and corner radius.

**FR-LTX-015 — Independent appearance**

Background, frame and padding settings shall remain independent of the LaTeX source.

### 3.6.2 Complete LaTeX Annotation

**FR-LTX-016 — Complete document input**

Users shall be able to import `.tex` files or provide complete LaTeX documents.

**FR-LTX-017 — Complete document rendering**

The system shall render complete LaTeX documents into print-oriented document output.

**FR-LTX-018 — Preview**

Users shall be able to preview rendered output before insertion.

**FR-LTX-019 — Annotation insertion**

Users shall be able to insert the rendered document as a movable and resizable annotation object.

**FR-LTX-020 — Page insertion**

Users shall be able to insert the rendered document as pages within an existing document.

**FR-LTX-021 — Insertion position**

Users shall be able to select where the rendered pages are inserted.

**FR-LTX-022 — Append**

Users shall be able to append rendered pages to the end of an existing document.

**FR-LTX-023 — Before/after insertion**

Users shall be able to insert pages before or after a selected page.

**FR-LTX-024 — Page replacement**

The system may support replacing selected pages, subject to confirmation.

**FR-LTX-025 — PDF rendering**

Complete LaTeX documents shall be exportable or renderable into PDF format.

**FR-LTX-026 — Source association**

The original LaTeX source should remain associated with inserted content wherever technically possible.

**FR-LTX-027 — Mathematical fidelity**

The system shall preserve mathematical formatting and typography to the extent supported by the rendering engine.

---

## 3.7 Handwriting and digital ink

(P1 — Core creative functionality)

**FR-INK-001 — Freehand handwriting**

The system shall support handwritten annotations.

**FR-INK-002 — Multiple writing styles**

The system shall provide separate writing styles, including\:

- Cursive handwriting.
- Monoline or print-style handwriting.

**FR-INK-003 — Pen presets**

The system shall support customizable pen presets.

**FR-INK-004 — Brush configuration**

Users shall be able to configure brush characteristics.

**FR-INK-005 — Pressure sensitivity**

The system should support pressure-sensitive input devices.

**FR-INK-006 — Stroke thickness**

Users shall be able to configure stroke thickness.

**FR-INK-007 — Stroke colour**

Users shall be able to configure ink colour.

**FR-INK-008 — Stroke movement**

Handwritten strokes shall remain independently movable and editable.

**FR-INK-009 — Imported handwriting fonts**

The system should support importing compatible handwriting fonts.

**FR-INK-010 — Personal handwriting generation**

The system shall provide a foundation for generating handwriting based on a user's writing characteristics.

**FR-INK-011 — Ink simulation**

The system shall support realistic ink-rendering effects.

**FR-INK-012 — Natural ink distribution**

The rendering system should reproduce characteristics such as\:

- Darker ink concentration at stroke beginnings.
- Variation in stroke thickness.
- Natural pressure variation.
- Ink accumulation at intersections.
- Subtle irregularities in character positioning.
- Natural letter and word spacing.

**FR-INK-013 — Writing variation**

Generated handwriting should support character variations to avoid mechanical repetition.

**FR-INK-014 — Optional handwriting effects**

Users should be able to configure the visual characteristics of generated handwriting.

**FR-INK-015 — Ink preservation**

The system shall preserve handwriting data when saving and reopening documents.

## 3.8 Handwriting capture and personalization

(P2 — Advanced functionality)

**FR-HWR-001 — Handwriting sample import**

Users shall be able to import images or scans containing their handwriting.

**FR-HWR-002 — Handwriting capture**

The system should support capturing handwriting through a camera or scanner workflow.

**FR-HWR-003 — Character analysis**

The system shall provide a mechanism to analyze character shapes and proportions.

**FR-HWR-004 — Stroke analysis**

The system should analyze stroke patterns and writing characteristics.

**FR-HWR-005 — Cursive analysis**

The system should analyze connections between characters.

**FR-HWR-006 — Spacing analysis**

The system should analyze baseline, slant, letter spacing and word spacing.

**FR-HWR-007 — Personal profile**

The system shall support storing a user-specific handwriting profile.

**FR-HWR-008 — Profile improvement**

Users shall be able to provide additional samples to improve their handwriting profile.

**FR-HWR-009 — Text generation**

Users shall be able to provide typed text and generate a handwritten representation using a selected handwriting profile.

**FR-HWR-010 — Training control**

Handwriting training shall be initiated by the user rather than performed continuously by default.

**FR-HWR-011 — Offline operation**

Handwriting analysis and generation shall be designed to operate locally without mandatory external APIs.

**FR-HWR-012 — Training modes**

The system shall support both clear cursive and monoline/print-style handwriting profiles.

---

## 3.9 Drawing and intelligent shape correction

(P1 / P2 — Drawing functionality)

**FR-DRW-001 — Freehand drawing**

The system shall support freehand drawing.

**FR-DRW-002 — Automatic line correction**

The system shall be capable of identifying rough lines and generating geometrically straight alternatives.

**FR-DRW-003 — Shape recognition**

The system should recognize common shapes, including\:

- Circles.
- Rectangles.
- Triangles.
- Polygons.
- Other supported geometric shapes.

**FR-DRW-004 — Shape refinement**

The system should convert rough sketches into more geometrically accurate shapes.

**FR-DRW-005 — Curve correction**

The system should smooth irregular curves while preserving their intended form.

**FR-DRW-006 — Stroke stabilization**

The system should reduce unintended wobbling in drawn strokes.

**FR-DRW-007 — Diagram correction**

The system should support alignment and refinement of diagram components.

**FR-DRW-008 — Automatic alignment**

The system should provide alignment and snapping assistance.

**FR-DRW-009 — Perspective assistance**

The system may provide assistance with maintaining consistent proportions and perspective.

**FR-DRW-010 — Manual mode**

Users shall be able to disable automatic drawing corrections.

**FR-DRW-011 — Assisted mode**

The system shall provide a mode in which corrections are suggested but require user approval.

**FR-DRW-012 — Intelligent mode**

The system should support configurable automatic correction.

**FR-DRW-013 — User control**

The user shall be able to accept, reject or adjust suggested corrections.

**FR-DRW-014 — Original preservation**

Automatic correction shall not irreversibly destroy the original drawing.

**FR-DRW-015 — Correction freedom**

The system shall not impose unwanted geometric corrections on drawings when the user has disabled such assistance.

## 3.10 Image and vector graphics

(P1 — Core creative functionality)

**FR-IMG-001 — Image import**

The system shall support importing external images.

**FR-IMG-002 — Image manipulation**

Users shall be able to modify supported imported images.

**FR-IMG-003 — Image positioning**

Users shall be able to reposition images within documents.

**FR-IMG-004 — Image resizing**

Users shall be able to resize images.

**FR-IMG-005 — Image transformation**

The system should provide basic image transformations.

**FR-IMG-006 — SVG conversion**

The system shall provide a mechanism for converting supported image content into SVG vector representations.

**FR-IMG-007 — Vector insertion**

Users shall be able to insert SVG graphics into documents.

**FR-IMG-008 — Vector editing**

The system should support editing SVG objects independently of other document content.

**FR-IMG-009 — Vector scaling**

SVG objects shall support scalable rendering without unnecessary rasterization.

**FR-IMG-010 — Vector positioning**

Users shall be able to move and position SVG objects independently.

**FR-IMG-011 — Decorative SVG assets**

The system should support small decorative SVG elements, including bookmarks, coloured labels, markers and visual indicators.

**FR-IMG-012 — Transparency**

The system should preserve supported image and vector transparency.

**FR-IMG-013 — Original image preservation**

The system should preserve the original imported image separately from its modified representation.

## 3.11 Smart Connectors and annotation nodes

(P1 — Core annotation functionality)

**FR-CON-001 — Annotation nodes**

The system shall allow users to create independent annotation nodes.

**FR-CON-002 — Node text**

Users shall be able to write text inside annotation nodes.

**FR-CON-003 — Node movement**

Users shall be able to move nodes independently.

**FR-CON-004 — Flexible connectors**

The system shall support connecting nodes and document objects using flexible lines.

**FR-CON-005 — Curved connectors**

The system should support curved connectors.

**FR-CON-006 — Connector customization**

Users shall be able to configure connector colour and thickness.

**FR-CON-007 — Multiple connections**

A node shall be able to connect to multiple supported objects or nodes.

**FR-CON-008 — Directional indicators**

The system should support optional arrows and directional indicators.

**FR-CON-009 — Connection preservation**

Moving a connected node shall preserve its logical connection to the associated object.

**FR-CON-010 — Object anchoring**

The system shall support associating annotations with specific document objects.

**FR-CON-011 — Anchored comments**

Users shall be able to attach comments to selected text or content.

**FR-CON-012 — Highlight regions**

Users shall be able to create customizable highlight regions.

**FR-CON-013 — Frames**

The system shall support frames that visually group related content.

**FR-CON-014 — Numbered references**

The system should support numbered markers and references.

**FR-CON-015 — Connector editing**

Users shall be able to modify existing connectors and their properties.

**FR-CON-016 — Connection recovery**

The system should restore valid object connections when reopening saved documents.

## 3.12 Creative tools and reusable components

(P2 — Extensible functionality)

This subsystem originates from the original Luminar concept: users should not be limited to tools provided by the application developer.

**FR-CRT-001 — Custom brushes**

Users shall be able to create and customize brushes.

**FR-CRT-002 — Custom tools**

The system should support creating reusable drawing and editing tools.

**FR-CRT-003 — Custom assets**

Users shall be able to create and save reusable artistic assets.

**FR-CRT-004 — Custom presets**

The system shall support saving tool configurations as reusable presets.

**FR-CRT-005 — Asset import**

Users shall be able to import compatible externally created assets.

**FR-CRT-006 — Asset reuse**

Users shall be able to reuse saved assets across documents.

**FR-CRT-007 — Asset organization**

The system should provide a mechanism for organizing custom assets.

**FR-CRT-008 — Shareable components**

The architecture should support exporting and importing reusable creative components.

**FR-CRT-009 — Optional functionality**

Users should be able to enable or disable optional tools independently.

## 3.13 Optional AI and intelligent objects

(P3 — Research and future expansion)

This subsystem is part of the original long-term vision. It must not become a dependency for ordinary document editing.

**FR-AI-001 — Optional AI architecture**

The system shall treat AI functionality as an optional, modular subsystem.

**FR-AI-002 — Local execution**

The architecture shall support local model execution.

**FR-AI-003 — Offline operation**

Supported local AI features shall operate without mandatory external API calls.

**FR-AI-004 — Ready-made models**

The system should support loading compatible pre-trained models.

**FR-AI-005 — Specialized models**

The system should provide a mechanism for training specialized models for particular creative tasks.

**FR-AI-006 — User-controlled training**

Training shall be initiated and controlled by the user.

**FR-AI-007 — Training completion**

The system shall provide a mechanism for saving completed model states.

**FR-AI-008 — Model freezing**

Users shall be able to preserve a trained model for subsequent use without continuous training.

**FR-AI-009 — Model replacement**

The architecture shall allow compatible models to be replaced without requiring fundamental changes to the document engine.

**FR-AI-010 — Model selection**

Users shall be able to select an appropriate model for supported tasks.

**FR-AI-011 — Resource management**

The AI subsystem should avoid unnecessary continuous CPU and GPU utilization.

**FR-AI-012 — Model reports**

The system may provide reports describing training progress, learned characteristics and model performance.

**FR-AI-013 — Experimental architectures**

The architecture should permit experimentation with alternative, potentially more resource-efficient learning mechanisms.

**FR-AI-014 — Intelligent objects**

The long-term system should support user-created objects with configurable appearance, state, behavior, memory and optional model integration.

**FR-AI-015 — Object portability**

The architecture should support exporting and importing compatible intelligent objects and their associated resources.

**FR-AI-016 — AI independence**

The document editor shall remain usable when all AI modules are disabled or unavailable.

## 3.14 Local storage and project persistence

(P0 — Foundation)

**FR-STO-001 — Local storage**

The system shall support saving projects to user-selected local directories.

**FR-STO-002 — Existing directory access**

Users shall be able to open and edit documents from existing filesystem locations.

**FR-STO-003 — Project representation**

The system shall maintain an editable representation of the document and its associated objects.

**FR-STO-004 — Asset persistence**

Associated images, SVGs, code, handwriting data and other required resources shall be preserved.

**FR-STO-005 — Project recovery**

The system should provide recovery mechanisms for interrupted saving or unexpected application termination.

**FR-STO-006 — No mandatory cloud account**

The application shall not require a cloud account for core functionality.

**FR-STO-007 — No proprietary storage lock-in**

The system shall not require users to store their projects exclusively in a proprietary cloud service.

**FR-STO-008 — Version history**

The system should support project version history.

**FR-STO-009 — Separate export destination**

Users shall be able to choose a destination for exported documents.

**FR-STO-010 — Reopen integrity**

Reopening a saved project shall restore its supported editable content and document organization.

---

## 3.15 Import and export requirements

| ID | Requirement | Priority |
|--------|--------|--------|
| FR-IO-001 | Import PDF files. | P0 |
| FR-IO-002 | Import HTML files. | P1 |
| FR-IO-003 | Import PNG images. | P1 |
| FR-IO-004 | Import JPEG images. | P1 |
| FR-IO-005 | Import SVG graphics. | P1 |
| FR-IO-006 | Import TXT files. | P1 |
| FR-IO-007 | Import Markdown files. | P1 |
| FR-IO-008 | Import Jupyter Notebook files. | P0 |
| FR-IO-009 | Import LaTeX `.tex` files. | P1 |
| FR-IO-010 | Export finished documents as PDF. | P0 |
| FR-IO-011 | Preserve supported formatting during export. | P0 |
| FR-IO-012 | Preserve vector graphics where supported. | P1 |
| FR-IO-013 | Preserve page dimensions and layout. | P0 |
| FR-IO-014 | Maintain editable project data independently of PDF export. | P0 |

The application should progressively expand format compatibility without sacrificing the integrity of existing document content.

---

# 4\. External interface requirements

## 4.1 User interface

**IR-UI-001\:** The application shall provide a desktop graphical interface.

**IR-UI-002\:** The interface shall use contextual tool presentation.

**IR-UI-003\:** The interface shall provide a document workspace with visible pages and editable objects.

**IR-UI-004\:** The interface shall provide access to layer management.

**IR-UI-005\:** The interface shall provide object selection and manipulation controls.

**IR-UI-006\:** The interface should avoid permanently occupying workspace space with unnecessary tools.

**IR-UI-007\:** The interface shall provide visual feedback for editing operations.

**IR-UI-008\:** The interface should maintain consistent interactions across document modules.

## 4.2 Filesystem interface

The application shall interact with the local filesystem for\:

- Opening documents.
- Saving projects.
- Importing external assets.
- Exporting PDF files.
- Managing associated project resources.
- Loading compatible local models.

## 4.3 Input device interface

The system should support\:

- Keyboard input.
- Mouse input.
- Touch input where supported by the platform.
- Stylus and digital pen input.
- Pressure-sensitive input devices where supported.

## 4.4 Clipboard interface

The system shall support copying compatible content, particularly\:

- Code.
- Text.
- Selected annotations.
- Other supported clipboard formats.

---

# 5\. Non-functional requirements

Functional requirements explain what Luminar does. Non-functional requirements explain how well it must do it.

These requirements are equally important.

## 5.1 Performance

**NFR-PER-001\:** Routine editing operations should provide responsive feedback.

**NFR-PER-002\:** Moving and resizing objects should not require unnecessary document re-rendering.

**NFR-PER-003\:** The system should render only the necessary document regions when practical.

**NFR-PER-004\:** Background operations should not unnecessarily block the editing interface.

**NFR-PER-005\:** Optional AI processes should not interfere with ordinary document editing.

**NFR-PER-006\:** Large documents should be handled using an appropriate resource-management strategy.

**NFR-PER-007\:** The system should minimize unnecessary memory and storage consumption.

*Numerical performance targets remain to be established through benchmarking.*

## 5.2 Reliability

**NFR-REL-001\:** The application shall preserve successfully saved document data.

**NFR-REL-002\:** Failed operations should not silently corrupt existing projects.

**NFR-REL-003\:** The system should provide recovery from interrupted save operations.

**NFR-REL-004\:** Unsupported imported content should produce an understandable error or warning.

**NFR-REL-005\:** The system should preserve the original source of imported documents whenever possible.

## 5.3 Usability

**NFR-USA-001\:** The application should provide an intuitive editing workflow.

**NFR-USA-002\:** Common editing operations should require minimal unnecessary interaction.

**NFR-USA-003\:** Features should be accessible without overwhelming the workspace.

**NFR-USA-004\:** Users should have control over automatic assistance.

**NFR-USA-005\:** The application should provide understandable error messages.

**NFR-USA-006\:** Object appearance and positioning should be configurable through accessible controls.

## 5.4 Maintainability

**NFR-MAI-001\:** The application should use a modular architecture.

**NFR-MAI-002\:** Independent feature modules should minimize unnecessary dependencies on one another.

**NFR-MAI-003\:** The document engine should remain independent of specific AI model implementations.

**NFR-MAI-004\:** New import and export formats should be addable without redesigning the entire application.

**NFR-MAI-005\:** The codebase should support testing of individual modules.

**NFR-MAI-006\:** Important internal interfaces should be documented.

## 5.5 Portability

**NFR-POR-001\:** The architecture should minimize unnecessary platform-specific dependencies.

**NFR-POR-002\:** The application should be designed with future desktop platform portability in mind.

**NFR-POR-003\:** Saved projects should not depend on temporary application memory.

## 5.6 Security and privacy

**NFR-SEC-001\:** Core document functionality shall not require external API access.

**NFR-SEC-002\:** User documents shall be stored locally unless the user explicitly chooses otherwise.

**NFR-SEC-003\:** The application shall not transmit document contents to external services as a mandatory part of normal operation.

**NFR-SEC-004\:** Imported files and assets should be handled safely.

**NFR-SEC-005\:** Any future code-execution facility shall operate with appropriate execution restrictions.

**NFR-SEC-006\:** Optional AI training data should remain under user control.

**NFR-SEC-007\:** The application should make optional external network activity transparent to the user.

## 5.7 Resource efficiency

**NFR-RES-001\:** AI models shall not be continuously trained by default.

**NFR-RES-002\:** AI inference and training should be independently controllable.

**NFR-RES-003\:** The application should support operation without a dedicated GPU for its core document functionality.

**NFR-RES-004\:** Resource-intensive features should be optional.

**NFR-RES-005\:** The application should avoid unnecessary duplicate storage of shared resources.

---

# 6\. Data requirements

## 6.1 Document data model

The application shall maintain a structured representation of each project.

A document may contain\:

- Document metadata.
- Pages.
- Layers.
- Text objects.
- Code objects.
- Mathematical objects.
- Image objects.
- SVG objects.
- Handwritten strokes.
- Annotation nodes.
- Connectors.
- Frames.
- References and bookmarks.

## 6.2 Object properties

Each editable object should maintain the properties applicable to its type\:

| Property | Description |
|--------|--------|
| Object ID | Unique object identification |
| Object type | Text, code, image, SVG, equation, etc. |
| Position | Object location |
| Dimensions | Width and height |
| Rotation | Object orientation |
| Layer ID | Associated layer |
| Visibility | Whether the object is visible |
| Lock state | Whether editing is restricted |
| Source | Original editable content, where available |
| Appearance | Colour, background, border and other styling |
| Relationships | Connections to other objects |

## 6.3 Project persistence

The saved project shall preserve\:

1. Page arrangement.
2. Layer organization.
3. Object positions and dimensions.
4. Editable source content.
5. Annotation relationships.
6. Appearance properties.
7. Associated resources.
8. Document metadata.

The proposed JSON and asset-file storage model is a preliminary implementation option, not a final decision.

# 7\. System constraints

The following constraints currently govern the project.

| ID | Constraint |
|--------|--------|
| SC-001 | Core functionality must operate locally. |
| SC-002 | Mandatory external API dependencies are not permitted. |
| SC-003 | AI functionality must remain optional. |
| SC-004 | AI training must be user-controlled. |
| SC-005 | Original imported content should be preserved. |
| SC-006 | The system must prioritize editable objects over flattened representations. |
| SC-007 | Feature modules should be independently maintainable. |
| SC-008 | The application should avoid unnecessary continuous GPU utilization. |
| SC-009 | The system should support local project storage. |
| SC-010 | The initial development should remain manageable for a Python-based implementation. |

# 8\. Requirements prioritization and development classification

A feature being part of the final vision does not mean it must be implemented immediately.

I recommend the following development classification.

**Phase 1 — Document foundation** (P0)

- Document creation and saving.
- PDF import and rendering.
- Page management.
- Editable objects.
- Layers.
- Object manipulation.
- Undo and redo.
- PDF export.

---

**Phase 2 — Academic workspace** (P0 / P1)

- Jupyter Notebook import.
- Editable code blocks.
- Code outputs.
- Text and Markdown.
- Independent note areas.
- LaTeX short annotation.
- Complete LaTeX document insertion.

---

**Phase 3 — Annotation and creative tools** (P1)

- Handwriting.
- Digital ink.
- Drawing tools.
- Smart Connectors.
- Frames and callouts.
- Image manipulation.
- SVG conversion.
- Reusable brushes and assets.

---

**Phase 4 — Intelligent handwriting and drawing** (P2)

- Handwriting capture.
- Personalized handwriting profiles.
- Handwriting generation.
- Realistic ink simulation.
- Intelligent shape recognition.
- Drawing refinement.

---

**Phase 5 — AI and extensibility** (P3)

- Local AI integration.
- Custom model training.
- Model freezing and reuse.
- Intelligent objects.
- Shareable intelligent components.
- Experimental resource-efficient learning architectures.

This is a proposed implementation sequence, not a restriction on the final product.

# 9\. Acceptance criteria

The SRS must eventually be verifiable through measurable tests.

The following are initial acceptance criteria.

| Test ID | Acceptance condition |
|--------|--------|
| AT-001 | A user can create, save and reopen a document. |
| AT-002 | An imported PDF can be displayed without destroying its original content. |
| AT-003 | A user can add, move and resize independent objects. |
| AT-004 | Layers can be hidden, locked and independently edited. |
| AT-005 | An imported Jupyter Notebook retains its structured code cells and outputs. |
| AT-006 | Code can be edited and copied. |
| AT-007 | Notes can be placed beside notebook content. |
| AT-008 | A LaTeX expression can be rendered into an SVG object. |
| AT-009 | The equation's colour, background and frame can be changed independently. |
| AT-010 | A complete LaTeX document can be inserted as an annotation or as pages. |
| AT-011 | Pages can be inserted before, after or appended to an existing document. |
| AT-012 | Handwritten annotations remain editable. |
| AT-013 | Images and SVG objects can be manipulated independently. |
| AT-014 | Connected annotation nodes retain their relationships after repositioning. |
| AT-015 | The application can export a document to PDF. |
| AT-016 | The application can perform its core editing operations without internet access. |
| AT-017 | Disabling AI does not prevent normal document editing. |

Numerical performance requirements, compatibility tests and stress tests will be established during the verification-planning stage.

# 10\. Out of scope and deferred requirements

To prevent scope expansion during initial development, the following capabilities are explicitly deferred.

1. Training large general-purpose language models.
2. Building a centralized cloud AI inference service.
3. Continuous background model training.
4. Mandatory online synchronization.
5. A public asset marketplace.
6. Advanced collaborative real-time editing.
7. Full replacement of professional image-editing software.
8. Universal OCR and handwriting recognition for every language.
9. A fully autonomous AI drawing system.
10. A guaranteed implementation of an entirely new low-compute AI architecture.

These may be considered in later releases.

# 11\. Open requirements and unresolved decisions

A proper SRS should explicitly identify what has not yet been decided.

These are not defects in the document. They are items for requirements clarification.

| ID | Open question |
|--------|--------|
| TBD-001 | Which desktop operating systems must the first release support? |
| TBD-002 | Should the primary document format be a custom project format, or should PDF remain the primary working format? |
| TBD-003 | How should scanned PDF OCR work? |
| TBD-004 | Should Jupyter code execution be integrated or should the first release only display imported code and outputs? |
| TBD-005 | Which image-to-SVG conversion methods should be supported? |
| TBD-006 | Should handwriting profiles support multiple languages? |
| TBD-007 | Which stylus and pressure-sensitive input devices must be supported? |
| TBD-008 | What are the minimum hardware requirements? |
| TBD-009 | Should reusable assets use a standardized package format? |
| TBD-010 | How should intelligent objects be sandboxed? |
| TBD-011 | What are the measurable performance targets? |
| TBD-012 | What exact project recovery and version-history mechanisms are required? |

These decisions should be resolved before their corresponding detailed design and implementation.

# 12\. Requirements traceability

Every requirement shall eventually be connected to three engineering artifacts.

**SRS — Requirements**

What must the software do?

**SDD — Software Design Description**

How will the software do it?

**Implementation**

How will the design be constructed?

**Verification and Validation**

Does the implementation satisfy the requirements?

For example\:

| Requirement | Design module | Test |
|--------|--------|--------|
| FR-PDF-001 | PDF Importer | AT-002 |
| FR-LYR-001 | Layer Manager | Layer tests |
| FR-CODE-002 | Notebook Importer | AT-005 |
| FR-LTX-003 | LaTeX Renderer | AT-008 |
| FR-CON-004 | Connector Engine | AT-014 |
| FR-STO-003 | Project Persistence | AT-001 |

The complete traceability matrix will be maintained as the project progresses.

---

# 13\. SRS completion and approval

This draft consolidates the requirements identified in the supplied project history, including the December 16 additions to the LaTeX subsystem. fileciteturn1file0

However, it is important to distinguish between a comprehensive first draft and an approved requirements baseline.

**Current document status**

Requirements coverage (Draft)

- [x] Original project vision
- [x] Document and PDF functionality
- [x] Layer-based editing
- [x] Jupyter and code integration
- [x] Both LaTeX modes
- [x] Handwriting and digital ink
- [x] Drawing assistance
- [x] Image and SVG functionality
- [x] Smart Connectors
- [x] Local storage
- [x] Optional AI architecture
- [x] Non-functional requirements
- [x] Acceptance criteria
- [x] Open decisions
- [ ] Detailed stakeholder review
- [ ] Requirement-by-requirement approval
- [ ] Baseline version 1.0

## 14\. Recommended engineering process from here

I suggest we follow this sequence rather than immediately jumping into coding.

| Stage | Deliverable | Status |
|--------|--------|--------|
| 1 | Requirements elicitation | Completed from available history |
| 2 | Requirements analysis | Drafted |
| 3 | Requirements clarification | Pending |
| 4 | SRS baseline 1.0 | Pending |
| 5 | Software architecture and design | Not started |
| 6 | Detailed module design | Not started |
| 7 | Implementation planning | Not started |
| 8 | Test planning | Not started |
| 9 | Implementation | Not started |
| 10 | Verification and validation | Not started |

**One important point\:** We should not begin the Software Design Description until the SRS has been reviewed and approved. Otherwise, we'll risk designing around assumptions that may later change.


