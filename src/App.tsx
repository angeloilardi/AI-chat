import { useCallback, useEffect, useRef, useState } from "react";
import Chat from "./components/Chat";
import Sidebar from "./components/Sidebar";
import { v4 as uuidv4 } from "uuid";
import GradientText from "./blocks/GradientText/GradientText";
import { CiMenuBurger } from "react-icons/ci";
import { IoMdClose } from "react-icons/io";
import useClickOutside from "./components/hooks/useClickOutside";
import WelcomeScreen from "./components/WelcomeScreen";
import DeleteConfirmationModal from "./components/DeleteConfirmationModal";

interface Source {
  title: string;
  url: string;
}

interface Message {
  role: "user" | "model";
  parts: { text: string }[];
  sources?: Source[];
}

interface Conversation {
  id: string;
  title: string;
  messages: Message[];
}

export default function App() {
  const getInitialConversations = () => {
    const saved = localStorage.getItem("conversations");
    if (saved && saved !== "[]") {
      try {
        const parsedConversations: Conversation[] = JSON.parse(saved);
        return parsedConversations.filter(
          (conv) => conv.messages && conv.messages.length > 0,
        );
      } catch (error) {
        console.error("Error parsing conversations from localStorage:", error);
        return []; // Return empty array on parsing error
      }
    }
    return []; // Always return empty array if no saved chats or empty array string
  };

  const initialConversations = getInitialConversations();
  const [conversations, setConversations] =
    useState<Conversation[]>(initialConversations);

  const [currentChatID, setCurrentChatID] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [chatToDeleteId, setChatToDeleteId] = useState<string | null>(null);

  async function getChatResponse(
    history: Message[],
    userInput: string,
  ): Promise<Message> {
    setIsLoading(true);
    try {
      // Strip 'sources' from past messages so @google/genai only gets { role, parts }
      const cleanHistory = history.map(({ role, parts }) => ({
        role,
        parts,
      }));

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          history: cleanHistory,
          message: userInput,
          useSearch: true,
        }),
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Request failed");

      setIsLoading(false);
      return {
        role: "model",
        parts: [{ text: data.text || "No response" }],
        sources: data.sources || [],
      };
    } catch (error: unknown) {
      setIsLoading(false);
      if (error instanceof Error) {
        console.error("Error getting chat response:", error.message);
      } else {
        console.error("Error getting chat response:", error);
      }
      return {
        role: "model",
        parts: [{ text: "Sorry, there was an error processing your request." }],
      };
    }
  }

  useEffect(() => {
    localStorage.setItem("conversations", JSON.stringify(conversations));
  }, [conversations]);

  const createNewConversation = () => {
    const newConv = {
      id: uuidv4(),
      title: `New chat`,
      messages: [],
    };
    setConversations([...conversations, newConv]);
    setCurrentChatID(newConv.id);
    setIsSidebarOpen(false);
  };

  const openDeleteModal = (id: string) => {
    setChatToDeleteId(id);
    setIsDeleteModalOpen(true);
  };

  const closeDeleteModal = () => {
    setIsDeleteModalOpen(false);
    setChatToDeleteId(null);
  };

  const confirmDeleteChat = () => {
    if (chatToDeleteId) {
      const updatedConversations = conversations.filter(
        (conv) => conv.id !== chatToDeleteId,
      );
      setConversations(updatedConversations);

      if (currentChatID === chatToDeleteId) {
        setCurrentChatID(updatedConversations[0]?.id || null);
      }
    }
    closeDeleteModal();
  };

  const deleteSelectedConversation = (id: string) => {
    openDeleteModal(id);
  };

  const activeConversation = conversations.find((c) => c.id === currentChatID);

  const chatToDeleteTitle = chatToDeleteId
    ? conversations.find((conv) => conv.id === chatToDeleteId)?.title ||
      "Untitled Chat"
    : "";

  const handleSubmit = async (userInput: string) => {
    if (!activeConversation) {
      const newConvId = uuidv4();
      const newConv: Conversation = {
        id: newConvId,
        title: "New chat",
        messages: [{ role: "user", parts: [{ text: userInput }] }],
      };
      setConversations([...conversations, newConv]);
      setCurrentChatID(newConvId);
      const assistantResponse = await getChatResponse([], userInput);
      setConversations((prev: Conversation[]) =>
        prev.map((conv) =>
          conv.id === newConvId
            ? {
                ...conv,
                messages: [...conv.messages, assistantResponse as Message],
              }
            : conv,
        ),
      );
      return;
    }

    const previousMessages = activeConversation.messages;

    setConversations((prev: Conversation[]) =>
      prev.map((conv) =>
        conv.id === currentChatID
          ? {
              ...conv,
              messages: [
                ...conv.messages,
                { role: "user", parts: [{ text: userInput }] },
              ],
            }
          : conv,
      ),
    );
    const assistantResponse = await getChatResponse(
      previousMessages,
      userInput,
    );
    setConversations((prev: Conversation[]) =>
      prev.map((conv) =>
        conv.id === currentChatID
          ? {
              ...conv,
              messages: [...conv.messages, assistantResponse as Message],
            }
          : conv,
      ),
    );
  };

  const titledChatsRef = useRef<Set<string>>(new Set());

  const fetchTitle = useCallback(async () => {
    const chatId = currentChatID;
    if (
      chatId &&
      !titledChatsRef.current.has(chatId) &&
      (activeConversation?.messages?.length ?? 0) > 1 &&
      activeConversation?.title === "New chat"
    ) {
      titledChatsRef.current.add(chatId);
      try {
        const cleanHistory = activeConversation.messages.map(
          ({ role, parts }) => ({ role, parts }),
        );

        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            history: cleanHistory,
            message:
              "Generate a short chat title using a maximum of 5 words. Return only the title text with no quotes or trailing punctuation.",
            useSearch: false,
          }),
        });

        const data = await response.json();
        if (response.ok && data.text) {
          const cleanTitle = data.text.replace(/^["']|["'.]+$/g, "").trim();
          setConversations((prev) =>
            prev.map((conv) =>
              conv.id === chatId
                ? {
                    ...conv,
                    title: cleanTitle || "Untitled Conversation",
                  }
                : conv,
            ),
          );
        }
      } catch (error) {
        console.error("Error getting chat title:", error);
      }
    }
  }, [activeConversation?.messages, activeConversation?.title, currentChatID]);

  useEffect(() => {
    fetchTitle();
  }, [activeConversation?.messages, currentChatID, fetchTitle]);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const sidebarRef = useRef(null! as HTMLDivElement);

  useClickOutside(sidebarRef, () => setIsSidebarOpen(false));

  const handleSelectConversation = (id: string) => {
    setCurrentChatID(id);
    if (window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleStartNewChat = () => {
    createNewConversation();
  };

  const handleContinuePreviousChats = () => {
    if (conversations.length > 0) {
      setCurrentChatID(conversations[0].id); // Load the first existing chat
      setIsSidebarOpen(true); // Optionally open sidebar to show existing chats on mobile
    } else {
      // Fallback: This path should ideally not be reached if the button is hidden
      // by hasPreviousChats, but it's good to have a safe fallback.
      createNewConversation();
    }
  };

  return (
    <div className={"h-dvh flex bg-gradient-to-r from-[#485563] to-[#29323c]"}>
      <div
        ref={sidebarRef}
        className={`
          fixed z-30 inset-y-0 left-0 transform
          bg-gray-900 text-white w-80 md:w-1/3 p-4
          transition-transform duration-300 ease-in-out
          ${isSidebarOpen ? "translate-x-0" : "-translate-x-full"}
          ${
            currentChatID
              ? "md:relative md:translate-x-0 md:flex md:flex-col md:shrink-0"
              : "md:hidden"
          }
        `}
      >
        <Sidebar
          conversations={conversations}
          activeId={currentChatID}
          onCreate={createNewConversation}
          onDelete={deleteSelectedConversation}
          onSelect={handleSelectConversation}
          isOpen={isSidebarOpen}
        />
      </div>
      <div className="flex flex-col w-full max-h-dvh">
        {currentChatID && (
          <div className="flex gap-4 md:hidden">
            <button
              className="text-gray-100 p-2 z-50"
              onClick={() => setIsSidebarOpen((prev) => !prev)}
            >
              {/* Toggle sidebar visibility on mobile */}
              {isSidebarOpen ? (
                <IoMdClose size={20} />
              ) : (
                <CiMenuBurger size={20} />
              )}
            </button>
            <GradientText className="text-4xl font-bold pl-4 !mx-0">
              FLUX
            </GradientText>
          </div>
        )}

        {currentChatID ? (
          <Chat
            conversation={activeConversation}
            onSendMessage={handleSubmit}
            isLoading={isLoading}
          />
        ) : (
          <WelcomeScreen
            onStartNewChat={handleStartNewChat}
            onContinuePreviousChats={handleContinuePreviousChats}
            hasPreviousChats={conversations.length > 0}
          />
        )}
      </div>
      <DeleteConfirmationModal
        isOpen={isDeleteModalOpen}
        onClose={closeDeleteModal}
        onConfirm={confirmDeleteChat}
        conversationTitle={chatToDeleteTitle}
      />
    </div>
  );
}
