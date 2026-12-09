/**
 * RenderCanvas.jsx - Fixed to Fit Properly Within Available Container Space
 *
 * This version ensures the canvas uses only the available space and exports correctly
 */

import React, { useEffect, useRef } from 'react';
import PropTypes from 'prop-types';
import { CanvasProvider, useCanvas } from '../Utils/CanvasContext';
import RenderElements from './RenderElements';
import RenderConnections from './RenderConnections';
import SidePanel from '../Components/Elements/SidePanel';
import ToolBar from '../Components/Elements/ToolBar/ToolBar';
import ProfileMenu from '../../../Layouts/Navbar/profileMenu';
import DeleteConfirmModal from '../Components/DeleteConfirmModal';
import PathPanel from '../Path/PathPanel';
import ViewportHUD from './ViewportHUD';
import { getPathMinimumDimensions, getPathMinimumScale } from '../Utils/imageSizing';
import RecommendationFeedbackModal from '../Feedback/RecommendationFeedbackModal';
import {
	getEligibleFeedbackGoals,
	getLegacyFeedbackGoals,
	sortFeedbackGoalsInReadingOrder,
} from '../Feedback/recommendationFeedbackUtils';
import { useAuth } from '../../../firebase/AuthContext';
import { prefetchRecommendationFeedbackStatuses } from '../../../firebase/recommendationFeedback';

const CanvasContent = () => {
	const {
		canvasRef,
		canvasId,
		backgroundImage,
		backgroundScale,
		updateBackgroundImage,
		removeBackgroundImage,
		updateBackgroundScale,
		exportCanvas,
		exportCanvasAsJSON,
		importCanvasFromJSON,
		updateMousePosition,
		resetSelection,
		handleElementMouseDown,
		handleElementMouseMove,
		handleElementMouseUp,
		handleElementWheel,
		addTextElement,
		addMentorElement,
		addImageElement,
		addImageFromSearch,
		elements,
		updateElement,
		connections,
		arrows,
		selectedIds,
		deleteSelected,
		savePathwayToBoard,
		viewportOffset,
		viewportZoom,
		setViewportOffset,
		setViewportZoom,
		screenToWorld,
		isConnecting,
		isCreatingArrow,
	} = useCanvas();
	const { currentUser } = useAuth();
	const supportsOverflowClip = typeof CSS !== 'undefined' && CSS.supports('overflow', 'clip');

	const [confirmOpen, setConfirmOpen] = React.useState(false);
	const [deletionSummary, setDeletionSummary] = React.useState(null);

	// My Path panel state
	const [pathOpen, setPathOpen] = React.useState(false);
	const [pathPrefill, setPathPrefill] = React.useState('');
	const [pathAnchorId, setPathAnchorId] = React.useState(null);
	const [substepsRequest, setSubstepsRequest] = React.useState(null);
	const [substepsFocusRequest, setSubstepsFocusRequest] = React.useState(null);
	const [activeToolPanel, setActiveToolPanel] = React.useState(null);
	const [feedbackOpen, setFeedbackOpen] = React.useState(false);
	const [feedbackViewportTransitioning, setFeedbackViewportTransitioning] = React.useState(false);
	const [feedbackSpotlightRect, setFeedbackSpotlightRect] = React.useState(null);
	const feedbackViewportRef = useRef(null);
	const feedbackViewportTimeoutRef = useRef(null);
	const pathAnchorElement = elements.find((element) => element.id === pathAnchorId) ?? null;

	const feedbackGoals = React.useMemo(
		() => sortFeedbackGoalsInReadingOrder(getEligibleFeedbackGoals(elements)),
		[elements],
	);
	const legacyFeedbackGoals = getLegacyFeedbackGoals(elements);
	const legacyFeedbackGoalIds = legacyFeedbackGoals.map((element) => element.id).join('|');
	const feedbackPlanIdsKey = JSON.stringify(
		[...new Set(feedbackGoals.map((element) => element.path?.planId).filter(Boolean))].sort(),
	);

	useEffect(() => {
		let isActive = true;
		const feedbackPlanIds = JSON.parse(feedbackPlanIdsKey);
		if (!currentUser?.uid || feedbackPlanIds.length === 0) return undefined;

		prefetchRecommendationFeedbackStatuses(currentUser.uid, feedbackPlanIds).catch((error) => {
			if (!isActive) return;
			// eslint-disable-next-line no-console
			console.error('Failed to preload recommendation feedback status:', error);
		});

		return () => {
			isActive = false;
		};
	}, [currentUser?.uid, feedbackPlanIdsKey]);

	useEffect(
		() => () => {
			if (feedbackViewportTimeoutRef.current) {
				window.clearTimeout(feedbackViewportTimeoutRef.current);
			}
		},
		[],
	);

	const getFeedbackGoalPaneSide = React.useCallback(
		(goalElement) => {
			const canvas = canvasRef.current;
			const initialViewport = feedbackViewportRef.current;
			if (!canvas || !initialViewport || !goalElement) return 'right';

			const width = Number(goalElement.width) || 320;
			const centerX = (Number(goalElement.x) || 0) + width / 2;
			const initialScreenX = centerX * initialViewport.zoom + initialViewport.offset.x;
			return initialScreenX < canvas.clientWidth / 2 ? 'left' : 'right';
		},
		[canvasRef],
	);

	const focusFeedbackGoal = React.useCallback(
		(goalElement) => {
			const canvas = canvasRef.current;
			if (!canvas || !feedbackViewportRef.current || !goalElement) return;

			const canvasRect = canvas.getBoundingClientRect();
			const width = Number(goalElement.width) || 320;
			const height = Number(goalElement.height) || 220;
			const elementScale = Math.max(Number(goalElement.scale) || 1, 0.1);
			const goalWidth = width * elementScale;
			const goalHeight = height * elementScale;
			const side = getFeedbackGoalPaneSide(goalElement);
			const viewportWidth = window.innerWidth || canvas.clientWidth;
			const paneCenterScreenX = viewportWidth * (side === 'left' ? 0.25 : 0.75);
			const paneCenterX = Math.max(0, Math.min(canvas.clientWidth, paneCenterScreenX - canvasRect.left));
			const zoom = Math.max(
				0.1,
				Math.min(
					2.5,
					((viewportWidth / 2) * 0.65) / goalWidth,
					(canvas.clientHeight * 0.72) / goalHeight,
				),
			);
			const centerX = (Number(goalElement.x) || 0) + width / 2;
			const centerY = (Number(goalElement.y) || 0) + height / 2;
			const focusedWidth = goalWidth * zoom;
			const focusedHeight = goalHeight * zoom;

			setFeedbackViewportTransitioning(true);
			setViewportZoom(zoom);
			setViewportOffset({
				x: paneCenterX - centerX * zoom,
				y: canvas.clientHeight / 2 - centerY * zoom,
			});
			setFeedbackSpotlightRect({
				left: canvasRect.left + paneCenterX - focusedWidth / 2,
				top: canvasRect.top + canvas.clientHeight / 2 - focusedHeight / 2,
				width: focusedWidth,
				height: focusedHeight,
			});
		},
		[canvasRef, getFeedbackGoalPaneSide, setViewportOffset, setViewportZoom],
	);

	const restoreFeedbackViewport = React.useCallback(() => {
		const initialViewport = feedbackViewportRef.current;
		if (!initialViewport) return;

		if (feedbackViewportTimeoutRef.current) {
			window.clearTimeout(feedbackViewportTimeoutRef.current);
		}
		setFeedbackViewportTransitioning(true);
		setViewportOffset(initialViewport.offset);
		setViewportZoom(initialViewport.zoom);
		setFeedbackSpotlightRect(null);
		feedbackViewportRef.current = null;
		feedbackViewportTimeoutRef.current = window.setTimeout(() => {
			setFeedbackViewportTransitioning(false);
			feedbackViewportTimeoutRef.current = null;
		}, 600);
	}, [setViewportOffset, setViewportZoom]);

	const closeRecommendationFeedback = React.useCallback(() => {
		restoreFeedbackViewport();
		setFeedbackOpen(false);
	}, [restoreFeedbackViewport]);

	React.useEffect(() => {
		if (legacyFeedbackGoals.length > 0) {
			// eslint-disable-next-line no-console
			console.warn(
				'[Recommendation feedback] Excluding saved goal paths without a planId:',
				legacyFeedbackGoalIds,
			);
		}
	}, [legacyFeedbackGoalIds, legacyFeedbackGoals.length]);

	const [isPanning, setIsPanning] = React.useState(false);
	const [isSpaceDown, setIsSpaceDown] = React.useState(false);
	const isSpaceDownRef = useRef(false);
	const panStartRef = React.useRef(null);

	const viewportZoomRef = useRef(viewportZoom);
	const viewportOffsetRef = useRef(viewportOffset);
	useEffect(() => {
		viewportZoomRef.current = viewportZoom;
	}, [viewportZoom]);
	useEffect(() => {
		viewportOffsetRef.current = viewportOffset;
	}, [viewportOffset]);

	React.useEffect(() => {
		const onKeyDown = (e) => {
			if (e.code === 'Space' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'INPUT') {
				e.preventDefault();
				isSpaceDownRef.current = true;
				setIsSpaceDown(true);
			}
		};
		const onKeyUp = (e) => {
			if (e.code === 'Space') {
				isSpaceDownRef.current = false;
				setIsSpaceDown(false);
				setIsPanning(false);
			}
		};
		window.addEventListener('keydown', onKeyDown);
		window.addEventListener('keyup', onKeyUp);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
			window.removeEventListener('keyup', onKeyUp);
		};
	}, []);

	useEffect(() => {
		const onKeyDown = (e) => {
			if (e.key === 'Escape' && (isConnecting || isCreatingArrow)) {
				e.preventDefault();
				resetSelection();
			}
		};

		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [isConnecting, isCreatingArrow, resetSelection]);

	const handleDeleteSelected = React.useCallback(() => {
		const items = [];

		selectedIds.forEach((id) => {
			const el = elements.find((e) => e.id === id);
			if (el) {
				items.push({ id, type: el.type, label: el.label || null });
			} else {
				const conn = connections.find((c) => c.id === id);
				if (conn) {
					items.push({ id, type: 'connection', label: conn.label || null });
				} else {
					const arrow = arrows.find((a) => a.id === id);
					if (arrow) items.push({ id, type: 'arrow', label: arrow.label || null });
				}
			}
		});

		const selectedElementIds = new Set(
			items.filter((i) => ['text', 'image', 'mentor'].includes(i.type)).map((i) => i.id),
		);
		const implicitCount =
			connections.filter(
				(c) => !selectedIds.has(c.id) && (selectedElementIds.has(c.startId) || selectedElementIds.has(c.endId)),
			).length +
			arrows.filter(
				(a) => !selectedIds.has(a.id) && (selectedElementIds.has(a.startId) || selectedElementIds.has(a.endId)),
			).length;

		setDeletionSummary({ items, implicitCount });
		setConfirmOpen(true);
	}, [selectedIds, elements, connections, arrows]);

	const requestDeleteGoalStack = React.useCallback(
		(elementId) => {
			const element = elements.find((candidate) => candidate.id === elementId);
			if (
				element?.type !== 'image' ||
				!element.path?.steps?.length ||
				selectedIds.size !== 1 ||
				!selectedIds.has(elementId)
			) {
				return;
			}
			handleDeleteSelected();
		},
		[elements, handleDeleteSelected, selectedIds],
	);

	useEffect(() => {
		const handleKeyDown = (e) => {
			if (e.key !== 'Delete' && e.key !== 'Backspace') return;
			const active = document.activeElement;
			if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) return;
			if (selectedIds.size > 0) handleDeleteSelected();
		};
		window.addEventListener('keydown', handleKeyDown);
		return () => window.removeEventListener('keydown', handleKeyDown);
	}, [selectedIds, handleDeleteSelected]);

	const handleWheel = React.useCallback(
		(e) => {
			if (!e.ctrlKey) {
				handleElementWheel(e);
				return;
			}
			e.preventDefault();

			const currentZoom = viewportZoomRef.current;
			const currentOffset = viewportOffsetRef.current;
			const zoomDelta = e.deltaY < 0 ? 0.1 : -0.1;
			const newZoom = Math.max(0.1, Math.min(5, currentZoom + zoomDelta));

			const canvasRect = canvasRef.current.getBoundingClientRect();
			const cursorX = e.clientX - canvasRect.left;
			const cursorY = e.clientY - canvasRect.top;

			setViewportOffset({
				x: cursorX - (cursorX - currentOffset.x) * (newZoom / currentZoom),
				y: cursorY - (cursorY - currentOffset.y) * (newZoom / currentZoom),
			});
			setViewportZoom(newZoom);
		},
		[handleElementWheel, canvasRef],
	);

	useEffect(() => {
		const el = canvasRef.current;
		if (!el) return undefined;
		el.addEventListener('wheel', handleWheel, { passive: false });
		return () => {
			if (el) el.removeEventListener('wheel', handleWheel);
		};
	}, [handleWheel]);

	useEffect(() => {
		if (supportsOverflowClip || !canvasRef.current) return undefined;

		const resetCanvasScroll = () => {
			if (canvasRef.current.scrollLeft || canvasRef.current.scrollTop) {
				canvasRef.current.scrollLeft = 0;
				canvasRef.current.scrollTop = 0;
			}
		};

		canvasRef.current.addEventListener('scroll', resetCanvasScroll, { passive: true });
		return () => canvasRef.current?.removeEventListener('scroll', resetCanvasScroll);
	}, [canvasRef, supportsOverflowClip]);

	// Entry door 2: "Build a path for this →" pill on a board element
	const openPathForElement = React.useCallback((content, triggeredByElementId = null) => {
		setActiveToolPanel(null);
		setPathPrefill(content ?? '');
		setPathAnchorId(triggeredByElementId);
		setSubstepsRequest(null);
		setPathOpen(true);
	}, []);

	const openRecommendationFeedback = () => {
		setActiveToolPanel(null);
		setPathOpen(false);
		setPathAnchorId(null);
		setSubstepsRequest(null);
		feedbackViewportRef.current = {
			offset: { ...viewportOffset },
			zoom: viewportZoom,
		};
		setFeedbackSpotlightRect(null);
		setFeedbackViewportTransitioning(false);
		setFeedbackOpen(true);
	};

	const openSubstepsForElement = React.useCallback(
		(elementId, stepId) => {
			const anchorElement = elements.find((element) => element.id === elementId);
			const step = anchorElement?.path?.steps?.find((candidate) => candidate.id === stepId);
			if (!anchorElement?.path || !step) return;

			setActiveToolPanel(null);
			setPathPrefill('');
			setPathAnchorId(elementId);
			setSubstepsRequest({
				elementId,
				stepId,
				goal: anchorElement.path.goal || anchorElement.path.goalSummary || '',
				path: anchorElement.path,
				step,
			});
			setPathOpen(true);
		},
		[elements],
	);

	const handleAddSubsteps = React.useCallback(
		({ elementId, stepId, subpath }) => {
			const anchorElement = elements.find((element) => element.id === elementId);
			if (!anchorElement?.path) return;

			updateElement({
				...anchorElement,
				path: {
					...anchorElement.path,
					steps: anchorElement.path.steps.map((step) =>
						step.id === stepId ? { ...step, subpath } : step,
					),
				},
			});
			setSubstepsRequest(null);
			setPathOpen(false);
			setPathAnchorId(null);
			setSubstepsFocusRequest({ elementId, stepId });
		},
		[elements, updateElement],
	);

	const closeSubstepsReview = React.useCallback(() => {
		setSubstepsRequest(null);
		setPathOpen(false);
		setPathAnchorId(null);
	}, []);

	const handleUpdatePath = React.useCallback(
		(nextPath) => {
			const anchorElement = elements.find((element) => element.id === pathAnchorId);
			if (anchorElement) updateElement({ ...anchorElement, path: nextPath });
		},
		[elements, pathAnchorId, updateElement],
	);

	const handleToolPanelChange = React.useCallback((panel) => {
		if (panel) {
			setPathOpen(false);
			setPathAnchorId(null);
			setSubstepsRequest(null);
		}
		setActiveToolPanel(panel);
	}, []);

	// "Put this path on my board" — anchored paths stay on the source element;
	// unanchored paths retain the existing text-element and arrow behavior.
	const handlePlacePathOnBoard = React.useCallback(
		({ goal, goalSummary, planId, steps, resourcesByStep }) => {
			if (pathAnchorId) {
				const anchorElement = elements.find((element) => element.id === pathAnchorId);
				if (anchorElement?.type === 'image') {
					const stepsToAttach = steps
						.filter((step) => !step.done)
						.map((step, index) => ({ ...step, order: index + 1 }));
					if (!stepsToAttach.length) {
						setPathOpen(false);
						setPathAnchorId(null);
						return;
					}

					const currentWidth = anchorElement.width || 1;
					const currentHeight = anchorElement.height || 1;
					const dimensions = getPathMinimumDimensions(
						currentWidth,
						currentHeight,
						anchorElement.imageAspectRatio,
					);
					const dx = (dimensions.width - currentWidth) / 2;
					const dy = (dimensions.height - currentHeight) / 2;
					updateElement({
						...anchorElement,
						x: anchorElement.x - dx,
						y: anchorElement.y - dy,
						width: dimensions.width,
						height: dimensions.height,
						scale: Math.max(
							anchorElement.scale || 1,
							getPathMinimumScale(dimensions.width, dimensions.height),
						),
						path: {
							version: 1,
							planId: planId ?? `path-${Date.now()}`,
							goal: goal || goalSummary || 'my goal',
							goalSummary: goalSummary || goal || 'my goal',
							createdAt: new Date().toISOString(),
							steps: stepsToAttach.map((step) => ({
								id: step.id,
								order: step.order,
								title: step.title,
								why: step.why,
								resources: resourcesByStep[step.id] ?? [],
								done: Boolean(step.done),
								doneAt: step.doneAt ?? null,
							})),
						},
					});
					setPathOpen(false);
					setPathAnchorId(null);
					return;
				}
			}

			const pathwaySteps = steps.map((step) => {
				const topOrg = (resourcesByStep[step.id] ?? [])[0];
				const helpLine = topOrg ? `\nWho can help: ${topOrg.name}${topOrg.phone ? ` — ${topOrg.phone}` : ''}` : '';
				return {
					order: step.order,
					title: step.title,
					detail: `${step.why}${helpLine}`,
					actionLabel: '',
					citations: topOrg?.citations ?? [],
				};
			});
			savePathwayToBoard({ name: `My path: ${goalSummary}`, source: 'path', pathwaySteps }, pathAnchorId);
			setPathOpen(false);
			setPathAnchorId(null);
		},
		[elements, pathAnchorId, savePathwayToBoard, updateElement],
	);

	const handleDrop = (e) => {
		e.preventDefault();

		// Check if this is a magazine element bank drop
		const magazineImageId = e.dataTransfer.getData('magazine-image-id');
		if (magazineImageId) {
			// File should be in dataTransfer.files
			const file = e.dataTransfer.files[0];
			if (file && file.type.startsWith('image/')) {
				const rect = canvasRef.current.getBoundingClientRect();
				const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
				addImageElement(file, world.x, world.y, { hideFileLabel: true });
			}
			return;
		}

		// Handle regular file drops
		const file = e.dataTransfer.files[0];
		if (!file || !file.type.startsWith('image/')) return;

		const rect = canvasRef.current.getBoundingClientRect();
		const world = screenToWorld(e.clientX - rect.left, e.clientY - rect.top);

		addImageElement(file, world.x, world.y);
	};

	const handleMouseDown = (e) => {
		if (e.target?.closest?.('textarea, input, [contenteditable="true"]')) {
			return;
		}

		if (isSpaceDownRef.current) {
			e.stopPropagation();
			window.getSelection()?.removeAllRanges();
			setIsPanning(true);
			panStartRef.current = {
				mouseX: e.clientX,
				mouseY: e.clientY,
				offsetX: viewportOffset.x,
				offsetY: viewportOffset.y,
			};
			return;
		}

		if (e.target === canvasRef.current) {
			console.log('Clicked on canvas background, resetting selection');
			resetSelection();
			return;
		}

		let current = e.target;
		let isSvgElement = false;

		while (current && !isSvgElement) {
			if (
				current.tagName === 'svg' ||
				current.tagName === 'SVG' ||
				current.tagName === 'line' ||
				current.tagName === 'circle' ||
				current.tagName === 'polygon'
			) {
				isSvgElement = true;
				break;
			}
			current = current.parentElement;
			if (current === canvasRef.current) break;
		}

		if (!isSvgElement && !e.target.hasAttribute('data-element-id')) {
			const closestElementWithId = e.target.closest('[data-element-id]');
			if (!closestElementWithId) {
				console.log('Clicked on empty space, resetting selection');
				resetSelection();
				return;
			}
		}

		handleElementMouseDown(e, canvasRef);
	};

	const handleMouseMove = (e) => {
		if (isPanning && panStartRef.current) {
			const dx = e.clientX - panStartRef.current.mouseX;
			const dy = e.clientY - panStartRef.current.mouseY;
			setViewportOffset({
				x: panStartRef.current.offsetX + dx,
				y: panStartRef.current.offsetY + dy,
			});
			return;
		}

		if (!canvasRef.current) return;

		const rect = canvasRef.current.getBoundingClientRect();
		const x = e.clientX - rect.left;
		const y = e.clientY - rect.top;

		updateMousePosition(x, y);
		handleElementMouseMove(e, canvasRef);
	};

	useEffect(() => {
		const handleGlobalMouseMove = (e) => {
			if (canvasRef.current) {
				const rect = canvasRef.current.getBoundingClientRect();
				updateMousePosition(e.clientX - rect.left, e.clientY - rect.top);
			}
		};

		document.addEventListener('mousemove', handleGlobalMouseMove);
		return () => {
			document.removeEventListener('mousemove', handleGlobalMouseMove);
		};
	}, [updateMousePosition]);

	const handleMouseUp = (e) => {
		setIsPanning(false);
		handleElementMouseUp(e);
	};

	// Handlers for SidePanel actions
	const handleAddText = () => {
		if (!canvasRef.current) return;
		const canvasRect = canvasRef.current.getBoundingClientRect();
		const world = screenToWorld(canvasRect.width / 2, canvasRect.height / 2);
		addTextElement(world.x, world.y);
	};

	const handleAddMentor = () => {
		if (!canvasRef.current) return;
		const canvasRect = canvasRef.current.getBoundingClientRect();
		const world = screenToWorld(canvasRect.width / 2, canvasRect.height / 2);
		addMentorElement(world.x, world.y);
	};

	const handleAddImage = (imageData, apiKey) => {
		if (!canvasRef.current) return;

		console.log('Handling image add with data:', imageData);

		if (!imageData || !imageData.url) {
			console.error('Invalid image data received');
			return;
		}

		// Trigger Unsplash download API to properly attribute the download
		if (apiKey && imageData.downloadLink) {
			fetch(imageData.downloadLink, {
				headers: {
					Authorization: `Client-ID ${apiKey}`,
				},
			}).catch((err) => console.error('Download trigger error:', err));
		}

		const canvasRect = canvasRef.current.getBoundingClientRect();
		const screenCenterX = canvasRect.width / 2;
		const screenCenterY = canvasRect.height / 2;
		const worldPos = screenToWorld(screenCenterX, screenCenterY);
		addImageFromSearch(imageData, worldPos.x, worldPos.y);
	};

	// Handle background image upload
	const handleBackgroundUpload = (file) => {
		if (!file || !file.type.startsWith('image/')) {
			console.error('Invalid file type for background');
			return;
		}

		const reader = new FileReader();
		reader.onload = (e) => {
			updateBackgroundImage({
				url: e.target.result,
				name: file.name,
				type: 'upload',
			});
		};
		reader.readAsDataURL(file);
	};

	// Handle background image from search
	const handleBackgroundFromSearch = (imageData, apiKey) => {
		if (!imageData || !imageData.url) {
			console.error('Invalid image data for background');
			return;
		}

		// Trigger Unsplash download API
		if (apiKey && imageData.downloadLink) {
			fetch(imageData.downloadLink, {
				headers: {
					Authorization: `Client-ID ${apiKey}`,
				},
			}).catch((err) => console.error('Download trigger error:', err));
		}

		updateBackgroundImage({
			url: imageData.url,
			name: imageData.title || 'Background Image',
			type: 'search',
			attribution: {
				photographer: imageData.photographer,
				photographerUrl: imageData.photographerUrl,
			},
		});
	};

	// Handle canvas export as PNG
	const handleExport = () => {
		const fileName = `vision-board-${new Date().toISOString().split('T')[0]}.png`;
		exportCanvas(fileName);
	};

	/**
	 * Handle canvas export as JSON
	 *
	 * Exports the canvas in JSON format with all elements preserved
	 * so it can be imported later for continued editing
	 */
	const handleExportJSON = () => {
		const fileName = `canvas-${new Date().toISOString().split('T')[0]}.json`;
		exportCanvasAsJSON(fileName);
	};

	/**
	 * Handle canvas import from JSON file
	 *
	 * Imports a previously exported canvas JSON file and restores
	 * all elements, connections, and settings
	 *
	 * @param {File} file - The JSON file to import
	 */
	const handleImport = async (file) => {
		// Show confirmation dialog since import will replace current canvas
		const confirmed = window.confirm(
			'Importing will replace your current canvas. Make sure you have saved your work. Continue?',
		);

		if (!confirmed) {
			return;
		}

		// Call the import function from context
		const success = await importCanvasFromJSON(file);

		if (success) {
			alert('Canvas imported successfully! All elements have been restored.');
		}
	};

	// Calculate background style with scale
	const getBackgroundStyle = () => {
		if (!backgroundImage) return {};

		const scaleDecimal = backgroundScale / 100;

		return {
			backgroundImage: `url(${backgroundImage.url})`,
			backgroundSize: `${100 * scaleDecimal}% ${100 * scaleDecimal}%`,
			backgroundPosition: 'center',
			backgroundRepeat: 'no-repeat',
		};
	};
	let canvasCursor;
	if (isPanning) canvasCursor = 'grabbing';
	else if (isSpaceDown) canvasCursor = 'grab';

	return (
		<div className="relative w-full h-full">
			{/* <p>Hi there</p> */}
			{/* Side panel with integrated handlers */}
			{/* <SidePanel
				handleAddText={handleAddText}
				handleAddMentor={handleAddMentor}
				addImage={handleAddImage}
				handleBackgroundUpload={handleBackgroundUpload}
				handleBackgroundFromSearch={handleBackgroundFromSearch}
				removeBackgroundImage={removeBackgroundImage}
				backgroundImage={backgroundImage}
				updateBackgroundScale={updateBackgroundScale}
				handleExport={handleExport}
			/> */}
			<div className=" rounded-xl absolute left-4 top-4  z-50  bg-white shadow flex flex-row">
				<ProfileMenu isCanvas />
			</div>
			<ToolBar
				handleAddText={handleAddText}
				handleAddMentor={handleAddMentor}
				addImage={handleAddImage}
				addImageElement={addImageElement}
				handleBackgroundUpload={handleBackgroundUpload}
				handleBackgroundFromSearch={handleBackgroundFromSearch}
				removeBackgroundImage={removeBackgroundImage}
				backgroundImage={backgroundImage}
				updateBackgroundScale={updateBackgroundScale}
				handleExport={handleExport}
				handleExportJSON={handleExportJSON}
				handleImport={handleImport}
				selectedCount={selectedIds.size}
				onDeleteSelected={handleDeleteSelected}
				activePanel={activeToolPanel}
				onActivePanelChange={handleToolPanelChange}
				onOpenPath={() => {
					setActiveToolPanel(null);
					setPathPrefill('');
					setPathAnchorId(null);
					setSubstepsRequest(null);
					setPathOpen(true);
				}}
			/>

			{/* My Path — the single surface replacing the old recommendation UI */}
			<PathPanel
				open={pathOpen}
				prefillQuery={pathPrefill}
				anchorElement={pathAnchorElement}
				substepsRequest={substepsRequest}
				onClose={() => {
					setPathOpen(false);
					setPathAnchorId(null);
					setSubstepsRequest(null);
				}}
				onPlaceOnBoard={handlePlacePathOnBoard}
				onUpdatePath={handleUpdatePath}
				onAddSubsteps={handleAddSubsteps}
				onCloseSubsteps={closeSubstepsReview}
			/>

			<button
				type="button"
				onClick={openRecommendationFeedback}
				className="absolute bottom-4 right-4 z-50 min-h-[44px] rounded-[10px] bg-[#053254] px-4 text-[15px] font-bold text-white shadow-lg hover:bg-[#0a4a78]"
				data-ui-element="true"
				data-export-hide="true"
			>
				Give feedback
			</button>

			{/* Main canvas drawing area - FITS WITHIN AVAILABLE CONTAINER SPACE */}
			{/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
			<div
				ref={canvasRef}
				className={`w-full h-full relative select-none ${supportsOverflowClip ? 'overflow-clip' : 'overflow-hidden'}`}
				style={{
					backgroundColor: backgroundImage ? 'transparent' : '#ffffff', // white background
					border: '1px solid #d1d5db', // gray-300
					boxSizing: 'border-box',
					cursor: canvasCursor,

					// Apply background image styling
					...getBackgroundStyle(),
				}}
				onDrop={handleDrop}
				onDragOver={(e) => e.preventDefault()}
				onMouseDown={handleMouseDown}
				onMouseMove={handleMouseMove}
				onMouseUp={handleMouseUp}
				onMouseLeave={handleMouseUp}
			>
				{/* Semi-transparent overlay when background is present to improve element visibility */}
				{backgroundImage && (
					<div className="absolute inset-0 bg-white bg-opacity-5 pointer-events-none" style={{ zIndex: -1 }} />
				)}

				<div
					style={{
						transform: `translate(${viewportOffset.x}px, ${viewportOffset.y}px) scale(${viewportZoom})`,
						transformOrigin: '0 0',
						position: 'absolute',
						inset: 0,
						pointerEvents: isPanning ? 'none' : 'auto',
						transition:
							feedbackOpen || feedbackViewportTransitioning
								? 'transform 550ms cubic-bezier(0.2, 0.8, 0.2, 1)'
								: undefined,
					}}
					className="select-none"
				>
					<RenderConnections />
					<RenderElements
						onOpenPanel={openPathForElement}
						onOpenSubsteps={openSubstepsForElement}
						onRequestDelete={requestDeleteGoalStack}
						substepsFocusRequest={substepsFocusRequest}
						panelAnchorId={pathOpen ? pathAnchorId : null}
					/>
				</div>

			</div>

			{/* HUD is outside the clipped canvas viewport so it cannot move with board scrolling. */}
			<div style={{ position: 'absolute', bottom: '1rem', left: '1rem', zIndex: 50 }}>
				<ViewportHUD
					zoom={viewportZoom}
					onZoomIn={() => setViewportZoom((z) => Math.min(5, parseFloat((z * 1.1).toFixed(3))))}
					onZoomOut={() => setViewportZoom((z) => Math.max(0.1, parseFloat((z * 0.9).toFixed(3))))}
					onReset={() => {
						setViewportZoom(1);
						setViewportOffset({ x: 0, y: 0 });
					}}
				/>
			</div>

			<RecommendationFeedbackModal
				key={currentUser?.uid ?? 'signed-out'}
				open={feedbackOpen}
				canvasId={canvasId}
				currentUser={currentUser}
				goals={feedbackGoals}
				legacyGoalCount={legacyFeedbackGoals.length}
				getGoalPaneSide={getFeedbackGoalPaneSide}
				onGoalFocus={focusFeedbackGoal}
				spotlightRect={feedbackSpotlightRect}
				onRestoreViewport={restoreFeedbackViewport}
				onClose={closeRecommendationFeedback}
			/>

			<DeleteConfirmModal
				open={confirmOpen}
				summary={deletionSummary}
				onClose={() => setConfirmOpen(false)}
				onConfirm={() => {
					deleteSelected();
					setConfirmOpen(false);
				}}
			/>
		</div>
	);
};

/**
 * RenderCanvas Component
 *
 * This component wraps the CanvasContent in a CanvasProvider
 * to provide the necessary context and connection to Firestore.
 *
 * @param {Object} props - Component props
 * @param {number|string} props.canvasId - ID of the canvas to render
 * @returns {JSX.Element} - Rendered canvas with context
 */
const RenderCanvas = ({ canvasId }) => (
	<CanvasProvider canvasId={canvasId}>
		<CanvasContent />
	</CanvasProvider>
);

RenderCanvas.propTypes = {
	canvasId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
};

export default RenderCanvas;
